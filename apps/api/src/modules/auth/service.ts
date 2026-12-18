import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { prisma } from '../../infrastructure/prisma.js';
import { mailer } from '../../infrastructure/mailer.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/error.js';
import type { RegisterInput } from '@vynk/validation';
import type { Role } from '@vynk/types';

const BCRYPT_ROUNDS = 12;

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

export async function register(input: RegisterInput) {
  const existing = await prisma.user.findFirst({
    where: { OR: [{ email: input.email.toLowerCase() }, { profile: { username: input.username } }] },
  });
  if (existing) {
    throw new HttpError(409, existing.email === input.email.toLowerCase() ? 'EMAIL_TAKEN' : 'USERNAME_TAKEN', 'Account already exists');
  }

  const passwordHash = await bcrypt.hash(input.password, BCRYPT_ROUNDS);
  const dob = new Date(input.dateOfBirth);
  const adult = dob <= new Date(Date.now() - 18 * 365.25 * 24 * 60 * 60 * 1000);

  const user = await prisma.user.create({
    data: {
      email: input.email.toLowerCase(),
      passwordHash,
      profile: {
        create: {
          username: input.username,
          displayName: input.displayName,
          languages: [],
        },
      },
      preferences: { create: {} },
      verification: {
        create: { status: adult ? 'PENDING' : 'UNVERIFIED', ageVerified: false },
      },
      wallet: { create: { balance: 0, pending: 0 } },
    },
    include: { profile: true, preferences: true },
  });

  // Email verification token (stored hashed; email sent via MailProvider)
  const verifyToken = crypto.randomBytes(32).toString('hex');
  await prisma.user.update({
    where: { id: user.id },
    data: { auditLogs: { create: { action: 'EMAIL_VERIFY_TOKEN', metadata: { hash: hashToken(verifyToken) } } } },
  });
  await mailer.send({
    to: user.email,
    subject: 'Verify your VYNK email',
    text: `Welcome to VYNK. Verify your email: ${env.WEB_ORIGIN}/verify-email?token=${verifyToken}`,
  });

  return user;
}

export async function login(email: string, password: string) {
  const user = await prisma.user.findUnique({
    where: { email: email.toLowerCase() },
    include: { profile: true },
  });
  if (!user || user.status !== 'ACTIVE') {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  return user;
}

export async function createRefreshTokenRecord(userId: string, deviceInfo?: string) {
  const raw = crypto.randomBytes(48).toString('hex');
  const expiresAt = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
  const record = await prisma.refreshToken.create({
    data: { userId, tokenHash: hashToken(raw), deviceInfo, expiresAt },
  });
  return { raw, record };
}

export async function verifyRefreshToken(raw: string) {
  const record = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    include: { user: { select: { id: true, role: true, status: true } } },
  });
  if (!record || record.revokedAt || record.expiresAt < new Date() || record.user.status !== 'ACTIVE') {
    return null;
  }
  return record;
}

export async function revokeRefreshToken(raw: string) {
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(raw), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function revokeAllUserTokens(userId: string) {
  await prisma.refreshToken.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export async function requestPasswordReset(email: string) {
  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  if (!user) return; // don't reveal existence
  const token = crypto.randomBytes(32).toString('hex');
  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: 'PASSWORD_RESET_TOKEN',
      entityType: 'User',
      entityId: user.id,
      metadata: { hash: hashToken(token) },
    },
  });
  await mailer.send({
    to: user.email,
    subject: 'Reset your VYNK password',
    text: `Reset your password: ${env.WEB_ORIGIN}/reset-password?token=${token}`,
  });
}

export async function resetPassword(token: string, newPassword: string) {
  const hash = hashToken(token);
  const log = await prisma.auditLog.findFirst({
    where: { action: 'PASSWORD_RESET_TOKEN', metadata: { path: ['hash'], equals: hash } },
    orderBy: { createdAt: 'desc' },
  });
  if (!log?.actorId) throw new HttpError(400, 'INVALID_TOKEN', 'Invalid or expired reset token');
  const passwordHash = await bcrypt.hash(newPassword, BCRYPT_ROUNDS);
  await prisma.$transaction([
    prisma.user.update({ where: { id: log.actorId }, data: { passwordHash } }),
    prisma.refreshToken.updateMany({ where: { userId: log.actorId, revokedAt: null }, data: { revokedAt: new Date() } }),
    prisma.auditLog.create({ data: { actorId: log.actorId, action: 'PASSWORD_RESET', entityType: 'User', entityId: log.actorId } }),
  ]);
}

export async function verifyEmail(token: string) {
  const hash = hashToken(token);
  const log = await prisma.auditLog.findFirst({
    where: { action: 'EMAIL_VERIFY_TOKEN', metadata: { path: ['hash'], equals: hash } },
    orderBy: { createdAt: 'desc' },
  });
  if (!log?.actorId) throw new HttpError(400, 'INVALID_TOKEN', 'Invalid or expired verification token');
  await prisma.user.update({
    where: { id: log.actorId },
    data: { emailVerifiedAt: new Date(), auditLogs: { create: { action: 'EMAIL_VERIFIED', entityType: 'User', entityId: log.actorId } } },
  });
}

export function publicUser(user: { id: string; email: string; role: Role; profile: { username: string; displayName: string; avatarUrl: string | null; country: string | null } | null }) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    username: user.profile?.username ?? null,
    displayName: user.profile?.displayName ?? null,
    avatarUrl: user.profile?.avatarUrl ?? null,
    country: user.profile?.country ?? null,
  };
}
