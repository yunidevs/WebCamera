import { Router } from 'express';
import type { Request, Response } from 'express';
import { registerSchema, loginSchema, forgotPasswordSchema, resetPasswordSchema, googleAuthSchema, onboardingSchema, matchingPreferencesSchema } from '@promeethub/validation';
import { validateBody } from '../../middleware/validate.js';
import { authLimiter } from '../../middleware/rateLimit.js';
import {
  requireAuth,
  setAuthCookies,
  clearAuthCookies,
  getRefreshCookie,
  getAccessCookie,
  signAccessToken,
  revokeAccessToken,
} from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import * as svc from './service.js';

export const authRouter: Router = Router();

authRouter.post('/register', authLimiter, validateBody(registerSchema), async (req: Request, res: Response) => {
  const user = await svc.register(req.body);
  const access = signAccessToken(user.id, user.role);
  const { raw } = await svc.createRefreshTokenRecord(user.id, req.headers['user-agent']);
  setAuthCookies(res, access, raw);
  res.status(201).json({ user: svc.publicUser(user) });
});

authRouter.post('/login', authLimiter, validateBody(loginSchema), async (req: Request, res: Response) => {
  const user = await svc.login(req.body.email, req.body.password);
  const access = signAccessToken(user.id, user.role);
  const { raw } = await svc.createRefreshTokenRecord(user.id, req.headers['user-agent']);
  setAuthCookies(res, access, raw);
  res.json({ user: svc.publicUser(user) });
});

authRouter.post('/google', authLimiter, validateBody(googleAuthSchema), async (req: Request, res: Response) => {
  const user = await svc.googleLogin(req.body.credential);
  const access = signAccessToken(user.id, user.role);
  const { raw } = await svc.createRefreshTokenRecord(user.id, req.headers['user-agent']);
  setAuthCookies(res, access, raw);
  res.json({ user: svc.publicUser(user) });
});

authRouter.patch('/matching-preferences', requireAuth, validateBody(matchingPreferencesSchema), async (req: Request, res: Response) => {
  const user = await svc.updateMatchingPreferences(req.userId!, req.body);
  res.json({ user });
});

authRouter.post('/onboarding', requireAuth, validateBody(onboardingSchema), async (req: Request, res: Response) => {
  const user = await svc.completeOnboarding(req.userId!, req.body);
  res.json({ user: svc.publicUser(user) });
});

authRouter.post('/logout', async (req: Request, res: Response) => {
  const raw = getRefreshCookie(req);
  try {
    await Promise.all([
      raw ? svc.revokeRefreshToken(raw) : Promise.resolve(),
      revokeAccessToken(getAccessCookie(req)),
    ]);
  } finally {
    clearAuthCookies(res);
  }
  res.json({ ok: true });
});

authRouter.post('/refresh', async (req: Request, res: Response) => {
  const raw = getRefreshCookie(req);
  if (!raw) {
    clearAuthCookies(res);
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'No refresh token' });
  }
  const record = await svc.verifyRefreshToken(raw);
  if (!record) {
    // Reuse detection: a rotated/revoked refresh token presented after the
    // grace window suggests theft — revoke the user's whole token family.
    const stale = await svc.inspectRefreshToken(raw);
    if (stale?.revokedAt && Date.now() - stale.revokedAt.getTime() > 20_000) {
      await svc.revokeAllUserTokens(stale.userId);
    }
    clearAuthCookies(res);
    return res.status(401).json({ code: 'UNAUTHORIZED', message: 'Invalid refresh token' });
  }
  await svc.revokeRefreshToken(raw);
  const access = signAccessToken(record.userId, record.user.role as never);
  const { raw: newRaw } = await svc.createRefreshTokenRecord(record.userId, req.headers['user-agent']);
  setAuthCookies(res, access, newRaw);
  res.json({ ok: true });
});

authRouter.post('/forgot-password', authLimiter, validateBody(forgotPasswordSchema), async (req: Request, res: Response) => {
  await svc.requestPasswordReset(req.body.email);
  res.json({ ok: true }); // always ok — don't reveal account existence
});

authRouter.post('/reset-password', authLimiter, validateBody(resetPasswordSchema), async (req: Request, res: Response) => {
  await svc.resetPassword(req.body.token, req.body.password);
  res.json({ ok: true });
});

authRouter.post('/verify-email', authLimiter, async (req: Request, res: Response) => {
  const token = typeof req.body?.token === 'string' ? req.body.token : '';
  await svc.verifyEmail(token);
  res.json({ ok: true });
});

authRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const user = await prisma.user.findUnique({
    where: { id: req.userId },
    include: {
      profile: true,
      preferences: true,
      verification: true,
      creatorProfile: true,
      wallet: { select: { balance: true, pending: true } },
    },
  });
  if (!user) return res.status(404).json({ code: 'NOT_FOUND', message: 'User not found' });
  const { passwordHash: _ph, ...safe } = user;
  res.json({ user: safe });
});
