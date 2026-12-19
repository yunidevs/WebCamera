import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { prisma } from '../../infrastructure/prisma.js';
import { mailer } from '../../infrastructure/mailer.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/error.js';
import type { RegisterInput, OnboardingInput } from '@vynk/validation';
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
  if (!user || user.status !== 'ACTIVE' || !user.passwordHash) {
    throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  }
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) throw new HttpError(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
  return user;
}

// ---------- Google OAuth ----------

interface GoogleIdentity {
  sub: string;
  email: string;
  name?: string;
  picture?: string;
}

async function verifyGoogleIdToken(credential: string): Promise<GoogleIdentity> {
  if (!env.GOOGLE_CLIENT_ID) {
    throw new HttpError(503, 'OAUTH_NOT_CONFIGURED', 'Google sign-in is not configured');
  }
  const res = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
  if (!res.ok) throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google sign-in failed');
  const payload = (await res.json()) as {
    aud?: string; sub?: string; email?: string; email_verified?: string | boolean;
    name?: string; picture?: string;
  };
  if (payload.aud !== env.GOOGLE_CLIENT_ID || !payload.sub || !payload.email) {
    throw new HttpError(401, 'INVALID_GOOGLE_TOKEN', 'Google sign-in failed');
  }
  if (payload.email_verified !== true && payload.email_verified !== 'true') {
    throw new HttpError(403, 'EMAIL_NOT_VERIFIED', 'Google email is not verified');
  }
  return { sub: payload.sub, email: payload.email.toLowerCase(), name: payload.name, picture: payload.picture };
}

async function uniqueUsername(base: string): Promise<string> {
  const clean = base.toLowerCase().replace(/[^a-z0-9_]/g, '').slice(0, 20) || 'user';
  for (let i = 0; i < 20; i++) {
    const candidate = i === 0 ? clean : `${clean}${Math.floor(Math.random() * 9000 + 1000)}`;
    const taken = await prisma.profile.findUnique({ where: { username: candidate }, select: { id: true } });
    if (!taken) return candidate;
  }
  return `${clean}_${Date.now().toString(36)}`;
}

export async function googleLogin(credential: string) {
  const identity = await verifyGoogleIdToken(credential);
  const email = identity.email.toLowerCase();

  let user = await prisma.user.findUnique({ where: { googleId: identity.sub } });
  if (!user) {
    user = await prisma.user.findUnique({ where: { email } });
    if (user) {
      // Link the Google identity to the existing account
      user = await prisma.user.update({
        where: { id: user.id },
        data: { googleId: identity.sub },
      });
    }
  }
  if (!user) {
    const username = await uniqueUsername(identity.name?.split(' ')[0] ?? email.split('@')[0] ?? 'user');
    user = await prisma.user.create({
      data: {
        email,
        googleId: identity.sub,
        profile: {
          create: {
            username,
            displayName: identity.name ?? username,
            avatarUrl: identity.picture ?? null,
            languages: [],
          },
        },
        preferences: { create: {} },
        verification: { create: { status: 'UNVERIFIED', ageVerified: false } },
        wallet: { create: { balance: 0, pending: 0 } },
      },
    });
    await prisma.auditLog.create({
      data: { actorId: user.id, action: 'OAUTH_SIGNUP', entityType: 'User', entityId: user.id, metadata: { provider: 'google' } },
    });
  }
  if (user.status !== 'ACTIVE') {
    throw new HttpError(403, 'ACCOUNT_DISABLED', 'This account is not active');
  }
  return prisma.user.findUniqueOrThrow({
    where: { id: user.id },
    include: { profile: true, preferences: true, verification: true },
  });
}

// ---------- Onboarding ----------

export async function completeOnboarding(userId: string, input: OnboardingInput) {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { profile: true } });
  if (!user || user.status !== 'ACTIVE') throw new HttpError(404, 'NOT_FOUND', 'User not found');

  const username =
    user.profile?.username?.toLowerCase() === input.alias.toLowerCase()
      ? user.profile.username
      : await uniqueUsername(input.alias);
  const displayName = input.alias;

  const updated = await prisma.user.update({
    where: { id: userId },
    data: {
      age: input.age,
      gender: input.gender,
      interestedIn: input.interestedIn,
      onboardingCompleted: true,
      profile: {
        upsert: {
          create: { username, displayName, languages: [] },
          update: { username, displayName },
        },
      },
    },
    include: { profile: true, preferences: true, verification: true },
  });
  await prisma.auditLog.create({
    data: {
      actorId: userId,
      action: 'ONBOARDING_COMPLETED',
      entityType: 'User',
      entityId: userId,
      // Self-declared adult status — NOT identity verification
      metadata: { age: input.age, gender: input.gender, interestedIn: input.interestedIn, selfDeclared: true },
    },
  });
  return updated;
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

export function publicUser(user: {
  id: string; email: string; role: Role;
  age?: number | null; gender?: string | null; interestedIn?: string[];
  onboardingCompleted?: boolean;
  profile: { username: string; displayName: string; avatarUrl: string | null; country: string | null } | null;
}) {
  return {
    id: user.id,
    email: user.email,
    role: user.role,
    age: user.age ?? null,
    gender: user.gender ?? null,
    interestedIn: user.interestedIn ?? [],
    onboardingCompleted: user.onboardingCompleted ?? false,
    username: user.profile?.username ?? null,
    displayName: user.profile?.displayName ?? null,
    avatarUrl: user.profile?.avatarUrl ?? null,
    country: user.profile?.country ?? null,
  };
}
