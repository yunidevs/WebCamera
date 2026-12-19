import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { profileUpdateSchema, preferencesSchema, paginationSchema } from '@vynk/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { HttpError } from '../../middleware/error.js';

export const profilesRouter: Router = Router();
const uuidParam = z.object({ id: z.string().uuid() });

// Public profile view — never leaks private data
function publicProfile(p: {
  username: string; displayName: string; bio: string | null; avatarUrl: string | null;
  country: string | null; languages: string[]; isPublic: boolean; createdAt: Date;
}) {
  return {
    username: p.username,
    displayName: p.displayName,
    bio: p.bio,
    avatarUrl: p.avatarUrl,
    country: p.country,
    languages: p.languages,
    createdAt: p.createdAt,
  };
}

profilesRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const profile = await prisma.profile.findUnique({ where: { userId: req.userId! } });
  if (!profile) return res.status(404).json({ code: 'NOT_FOUND', message: 'Profile not found' });
  res.json({ profile });
});

profilesRouter.patch('/me', requireAuth, validateBody(profileUpdateSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof profileUpdateSchema>;
  const profile = await prisma.profile.update({ where: { userId: req.userId! }, data });
  res.json({ profile });
});

profilesRouter.get('/preferences', requireAuth, async (req: Request, res: Response) => {
  const prefs = await prisma.userPreferences.findUnique({ where: { userId: req.userId! } });
  res.json({ preferences: prefs });
});

profilesRouter.patch('/preferences', requireAuth, validateBody(preferencesSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof preferencesSchema>;
  const prefs = await prisma.userPreferences.upsert({
    where: { userId: req.userId! },
    create: { userId: req.userId!, ...data },
    update: data,
  });
  res.json({ preferences: prefs });
});

// Public discovery — social profiles only, excludes private creators unless opted in separately
profilesRouter.get('/', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const where = {
    isPublic: true,
    user: { status: 'ACTIVE', role: { in: ['USER' as const, 'CREATOR' as const] }, onboardingCompleted: true, age: { gte: 18 } },
  };
  const [items, total] = await Promise.all([
    prisma.profile.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, role: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.profile.count({ where }),
  ]);
  res.json({
    items: items.map((p) => ({ ...publicProfile(p), userId: p.user.id, role: p.user.role })),
    total, page, pageSize,
  });
});

profilesRouter.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const { id } = uuidParam.parse(req.params);
  const profile = await prisma.profile.findUnique({
    where: { userId: id },
    include: {
      user: { select: { id: true, role: true, status: true, createdAt: true, verification: { select: { status: true, ageVerified: true } } } },
    },
  });
  if (!profile || !profile.isPublic || profile.user.status !== 'ACTIVE') {
    throw new HttpError(404, 'NOT_FOUND', 'Profile not found');
  }
  res.json({ profile: { ...publicProfile(profile), userId: profile.userId, role: profile.user.role, memberSince: profile.user.createdAt, verification: profile.user.verification } });
});

// Admin: list all users
profilesRouter.get('/admin/users', requireAuth, requireRole('ADMIN', 'MODERATOR'), validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.user.findMany({
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { profile: { select: { username: true, displayName: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.user.count(),
  ]);
  res.json({
    items: items.map((u) => ({ id: u.id, email: u.email, role: u.role, status: u.status, username: u.profile?.username, displayName: u.profile?.displayName, createdAt: u.createdAt })),
    total, page, pageSize,
  });
});
