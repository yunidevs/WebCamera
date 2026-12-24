import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import multer from 'multer';
import path from 'node:path';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { Prisma } from '@prisma/client';
import { profileUpdateSchema, preferencesSchema, paginationSchema, discoveryFilterSchema } from '@promeethub/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { getOnlineUserIds, getPresence } from '../../infrastructure/presence.js';
import { HttpError } from '../../middleware/error.js';

export const profilesRouter: Router = Router();
const uuidParam = z.object({ id: z.string().uuid() });

// ---------- avatar uploads ----------
const uploadsDir = fileURLToPath(new URL('../../../uploads/avatars', import.meta.url));
fs.mkdirSync(uploadsDir, { recursive: true });

const AVATAR_MIME: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
};

const avatarUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    if (AVATAR_MIME[file.mimetype]) cb(null, true);
    else cb(new HttpError(400, 'INVALID_FILE_TYPE', 'Only JPG, PNG or WebP images are allowed'));
  },
});

profilesRouter.post('/avatar', requireAuth, avatarUpload.single('avatar'), async (req: Request, res: Response) => {
  const file = req.file;
  if (!file) throw new HttpError(400, 'NO_FILE', 'No image uploaded');
  const ext = AVATAR_MIME[file.mimetype]!;
  const name = `${req.userId}-${randomUUID()}${ext}`;
  await fs.promises.writeFile(path.join(uploadsDir, name), file.buffer);

  // Remove previous uploaded file (presets like /avatars/*.svg are kept)
  const previous = await prisma.profile.findUnique({
    where: { userId: req.userId! },
    select: { avatarUrl: true },
  });
  if (previous?.avatarUrl?.startsWith('/uploads/')) {
    void fs.promises.unlink(path.join(uploadsDir, path.basename(previous.avatarUrl))).catch(() => {});
  }

  const avatarUrl = `/uploads/avatars/${name}`;
  await prisma.profile.update({ where: { userId: req.userId! }, data: { avatarUrl } });
  res.json({ avatarUrl });
});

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
profilesRouter.get('/', requireAuth, validateQuery(discoveryFilterSchema), async (req: Request, res: Response) => {
  const { page, pageSize, gender, online, ageMin, ageMax, country, q } =
    req.query as unknown as {
      page: number; pageSize: number; gender: 'ALL' | 'MALE' | 'FEMALE';
      online: 'ALL' | 'ONLINE'; ageMin?: number; ageMax?: number; country?: string; q?: string;
    };

  const me = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { interestedIn: true, preferences: { select: { matchingCountries: true, matchingLanguages: true } } },
  });
  // "ALL" must return every eligible profile; a specific gender filters strictly.
  const preferredGender = gender === 'ALL' ? undefined : [gender];
  const ageFilter = {
    gte: ageMin ?? 18,
    ...(ageMax ? { lte: ageMax } : {}),
  };
  const countryFilter = country?.toUpperCase()
    ?? (me?.preferences?.matchingCountries?.length ? { in: me.preferences.matchingCountries } : undefined);

  const onlineUserIds = online === 'ONLINE' ? await getOnlineUserIds() : undefined;
  const where: Prisma.ProfileWhereInput = {
    isPublic: true,
    ...(q ? {
      OR: [
        { displayName: { contains: q, mode: 'insensitive' } },
        { username: { contains: q, mode: 'insensitive' } },
        { bio: { contains: q, mode: 'insensitive' } },
      ],
    } : {}),
    ...(countryFilter ? { country: typeof countryFilter === 'string' ? countryFilter : countryFilter } : {}),
    user: {
      id: onlineUserIds
        ? { not: req.userId!, in: onlineUserIds }
        : { not: req.userId! },
      status: 'ACTIVE',
      role: { in: ['USER' as const, 'CREATOR' as const] },
      onboardingCompleted: true,
      age: ageFilter,
      ...(preferredGender ? { gender: { in: preferredGender } } : {}),
    },
  };
  const [items, total] = await Promise.all([
    prisma.profile.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { user: { select: { id: true, role: true, age: true, gender: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.profile.count({ where }),
  ]);
  const presence = await getPresence(items.map((p) => p.user.id));
  res.json({
    items: items.map((p) => {
      const pres = presence.get(p.user.id) ?? { online: false, inCall: false };
      return {
        ...publicProfile(p),
        userId: p.user.id,
        role: p.user.role,
        age: p.user.age,
        gender: p.user.gender,
        online: pres.online,
        inCall: pres.inCall,
      };
    }),
    total, page, pageSize,
  });
});

profilesRouter.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const { id } = uuidParam.parse(req.params);
  const profile = await prisma.profile.findUnique({
    where: { userId: id },
    include: {
      user: { select: { id: true, role: true, status: true, createdAt: true, age: true, gender: true, verification: { select: { status: true, ageVerified: true } } } },
    },
  });
  if (!profile || !profile.isPublic || profile.user.status !== 'ACTIVE') {
    throw new HttpError(404, 'NOT_FOUND', 'Profile not found');
  }
  const pres = (await getPresence([id])).get(id) ?? { online: false, inCall: false };
  res.json({
    profile: {
      ...publicProfile(profile),
      userId: profile.userId,
      role: profile.user.role,
      age: profile.user.age,
      gender: profile.user.gender,
      online: pres.online,
      inCall: pres.inCall,
      memberSince: profile.user.createdAt,
      verification: profile.user.verification,
    },
  });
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
