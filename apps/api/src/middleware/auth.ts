import jwt from 'jsonwebtoken';
import { randomUUID } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { env } from '../config/env.js';
import { prisma } from '../infrastructure/prisma.js';
import { redis } from '../infrastructure/redis.js';
import type { Role } from '@promeethub/types';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      userId?: string;
      userRole?: Role;
    }
  }
}

const ACCESS_COOKIE = 'promeethub_at';
const REFRESH_COOKIE = 'promeethub_rt';

const cookieOpts = {
  httpOnly: true,
  // Production may use separate web/API origins, so cross-site cookies need
  // SameSite=None and Secure. Local development uses same-site localhost.
  sameSite: env.NODE_ENV === 'production' ? 'none' as const : 'lax' as const,
  secure: env.NODE_ENV === 'production',
  path: '/',
};

export function setAuthCookies(res: Response, accessToken: string, refreshToken: string) {
  res.cookie(ACCESS_COOKIE, accessToken, { ...cookieOpts, maxAge: 15 * 60 * 1000 });
  res.cookie(REFRESH_COOKIE, refreshToken, { ...cookieOpts, maxAge: 30 * 24 * 60 * 60 * 1000, path: '/api/v1/auth' });
}

export function clearAuthCookies(res: Response) {
  res.clearCookie(ACCESS_COOKIE, { ...cookieOpts, path: '/' });
  res.clearCookie(REFRESH_COOKIE, { ...cookieOpts, path: '/api/v1/auth' });
}

export function getAccessCookie(req: Request): string | undefined {
  return req.cookies?.[ACCESS_COOKIE];
}

export function getRefreshCookie(req: Request): string | undefined {
  return req.cookies?.[REFRESH_COOKIE];
}

export function signAccessToken(userId: string, role: Role): string {
  return jwt.sign(
    { sub: userId, role },
    env.JWT_ACCESS_SECRET,
    {
      jwtid: randomUUID(),
      expiresIn: env.JWT_ACCESS_TTL as unknown as jwt.SignOptions['expiresIn'],
    },
  );
}

interface AccessPayload {
  sub: string;
  role: Role;
  jti?: string;
}

export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  const token = getAccessCookie(req) ?? bearerToken(req);
  if (!token) return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Authentication required' });
  let payload: AccessPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as AccessPayload;
  } catch {
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid or expired token' });
  }
  if (payload.jti && await isTokenRevoked(payload.jti)) {
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Session revoked' });
  }
  const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, role: true, status: true } });
  if (!user || user.status !== 'ACTIVE') {
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Account unavailable' });
  }
  req.userId = user.id;
  req.userRole = user.role;
  next();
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

export async function revokeAccessToken(token?: string) {
  if (!token) return;
  let payload: jwt.JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as jwt.JwtPayload;
  } catch {
    return;
  }
  if (!payload.jti || !payload.exp) return;
  const ttlSeconds = Math.ceil(payload.exp - Date.now() / 1000);
  if (ttlSeconds > 0) {
    await redis.set(`revoked:${payload.jti}`, '1', 'EX', ttlSeconds);
  }
}
