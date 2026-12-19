import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../infrastructure/prisma.js';
import { redis } from '../infrastructure/redis.js';
import type { Role } from '@vynk/types';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      userRole?: Role;
    }
  }
}

const ACCESS_COOKIE = 'vynk_at';
const REFRESH_COOKIE = 'vynk_rt';

const cookieOpts = {
  httpOnly: true,
  // 'none' + secure so cookies also flow when the app is opened via a
  // different local origin (127.0.0.1 vs localhost vs preview proxy).
  // Secure cookies are accepted on http://localhost and http://127.0.0.1.
  sameSite: 'none' as const,
  secure: true,
  path: '/',
};

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, accessToken, { ...cookieOpts, maxAge: 15 * 60 * 1000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOpts, maxAge: 30 * 24 * 60 * 60 * 1000, path: '/api/v1/auth' });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { path: '/' });
  res.clearCookie(REFRESH_COOKIE, { path: '/api/v1/auth' });
}

export function getAccessCookie(req: Request): string | undefined {
  return req.cookies?.[ACCESS_COOKIE];
}

export function getRefreshCookie(req: Request): string | undefined {
  return req.cookies?.[REFRESH_COOKIE];
}

export function signAccessToken(userId: string, role: Role): string {
  return jwt.sign({ sub: userId, role }, env.JWT_ACCESS_SECRET, { expiresIn: env.JWT_ACCESS_TTL as unknown as jwt.SignOptions['expiresIn'] });
}

export function signRefreshToken(userId: string, tokenId: string): string {
  return jwt.sign({ sub: userId, jti: tokenId }, env.JWT_REFRESH_SECRET, { expiresIn: env.JWT_REFRESH_TTL as unknown as jwt.SignOptions['expiresIn'] });
}

interface AccessPayload {
  sub: string;
  role: Role;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = getAccessCookie(req) ?? bearerToken(req);
  if (!token) return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Authentication required' });
  try {
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, role: true, status: true } });
    if (!user || user.status !== 'ACTIVE') {
      return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Account unavailable' });
    }
    req.userId = user.id;
    req.userRole = user.role;
    next();
  } catch {
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid or expired token' });
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.userId) return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Authentication required' });
    if (!req.userRole || !roles.includes(req.userRole)) {
      return res.status(403).json({ code: 'FORBIDDEN', message: 'Insufficient permissions' });
    }
    next();
  };
}

function bearerToken(req: Request): string | undefined {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) return header.slice(7);
  return undefined;
}

export async function isTokenRevoked(tokenId: string): Promise<boolean> {
  const revoked = await redis.get(`revoked:${tokenId}`);
  return revoked === '1';
}
