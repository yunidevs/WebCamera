import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { creatorProfileSchema, paginationSchema } from '@promeethub/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import type { Prisma } from '@prisma/client';
import { RATE_TIERS } from '@promeethub/shared';
import { HttpError } from '../../middleware/error.js';
import { areBlocked } from '../blocks/routes.js';

export const creatorsRouter: Router = Router();

const RATE_MAP = { BASIC: RATE_TIERS.BASIC, STANDARD: RATE_TIERS.STANDARD, PREMIUM: RATE_TIERS.PREMIUM } as const;

// Verified adult creators only — gated discovery (spec §4)
creatorsRouter.get('/', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const requesterVerification = await prisma.userVerification.findUnique({ where: { userId: req.userId } });
  if (requesterVerification?.status !== 'VERIFIED' || !requesterVerification.ageVerified) {
    throw new HttpError(403, 'AGE_VERIFICATION_REQUIRED', 'Age verification required to browse private creators');
  }

  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const where: Prisma.CreatorProfileWhereInput = {
    isAvailable: true,
    status: 'VERIFIED',
    user: {
      status: 'ACTIVE',
      verification: { status: 'VERIFIED', ageVerified: true },
    },
  };
  const creators = await prisma.creatorProfile.findMany({
    where,
    skip: (page - 1) * pageSize,
    take: pageSize,
    include: {
      user: {
        select: {
          id: true,
          profile: { select: { username: true, displayName: true, avatarUrl: true, bio: true, country: true, languages: true } },
          verification: { select: { status: true } },
        },
      },
    },
    orderBy: { createdAt: 'desc' },
  });

  // Filter out blocked relationships
  const filtered: typeof creators = [];
  for (const c of creators) {
    if (c.userId !== req.userId && !(await areBlocked(req.userId!, c.userId))) filtered.push(c);
  }

  res.json({
    items: filtered.map((c) => ({
      id: c.userId,
      displayName: c.displayName,
      bio: c.bio ?? c.user.profile?.bio,
      avatarUrl: c.user.profile?.avatarUrl,
      country: c.user.profile?.country,
      languages: c.user.profile?.languages,
      rateTier: c.rateTier,
      rateCreditsPerMinute: RATE_MAP[c.rateTier as keyof typeof RATE_MAP] ?? RATE_TIERS.STANDARD,
      isAvailable: c.isAvailable,
    })),
    page,
    pageSize,
  });
});

creatorsRouter.get('/:userId', requireAuth, async (req: Request, res: Response) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
  const creator = await prisma.creatorProfile.findUnique({
    where: { userId },
    include: {
      user: {
        select: {
          id: true, status: true,
          profile: { select: { username: true, displayName: true, avatarUrl: true, bio: true, country: true, languages: true } },
          verification: { select: { status: true, ageVerified: true } },
        },
      },
      slots: true,
    },
  });
  if (!creator || creator.status !== 'VERIFIED' || !creator.isAvailable || creator.user.status !== 'ACTIVE') {
    throw new HttpError(404, 'NOT_FOUND', 'Creator not available');
  }
  if (await areBlocked(req.userId!, userId)) throw new HttpError(404, 'NOT_FOUND', 'Creator not available');
  res.json({
    creator: {
      id: creator.userId,
      displayName: creator.displayName,
      bio: creator.bio,
      avatarUrl: creator.user.profile?.avatarUrl,
      username: creator.user.profile?.username,
      country: creator.user.profile?.country,
      languages: creator.user.profile?.languages,
      rateTier: creator.rateTier,
      rateCreditsPerMinute: RATE_MAP[creator.rateTier as keyof typeof RATE_MAP] ?? RATE_TIERS.STANDARD,
      availability: creator.slots,
    },
  });
});

// Creator self-service: create/update own creator profile (requires verified adult)
creatorsRouter.post('/me', requireAuth, validateBody(creatorProfileSchema), async (req: Request, res: Response) => {
  const verification = await prisma.userVerification.findUnique({ where: { userId: req.userId } });
  if (verification?.status !== 'VERIFIED' || !verification.ageVerified) {
    throw new HttpError(403, 'VERIFICATION_REQUIRED', 'Verified adult status required to become a creator');
  }
  const data = req.body as z.infer<typeof creatorProfileSchema>;
  const creator = await prisma.creatorProfile.upsert({
    where: { userId: req.userId! },
    create: {
      userId: req.userId!,
      displayName: data.displayName,
      bio: data.bio,
      rateTier: data.rateTier,
      isAvailable: data.isAvailable ?? false,
      status: 'PENDING',
    },
    update: {
      displayName: data.displayName,
      bio: data.bio,
      rateTier: data.rateTier,
      ...(data.isAvailable !== undefined ? { isAvailable: data.isAvailable } : {}),
    },
  });
  await prisma.user.update({ where: { id: req.userId }, data: { role: 'CREATOR' } });
  res.json({ creator });
});

creatorsRouter.get('/me', requireAuth, async (req: Request, res: Response) => {
  const creator = await prisma.creatorProfile.findUnique({
    where: { userId: req.userId },
    include: { slots: true },
  });
  res.json({ creator });
});

// Availability slots
creatorsRouter.put('/me/availability', requireAuth, async (req: Request, res: Response) => {
  const creator = await prisma.creatorProfile.findUnique({ where: { userId: req.userId } });
  if (!creator) throw new HttpError(404, 'NOT_FOUND', 'Creator profile not found');
  const slots = z.array(z.object({
    dayOfWeek: z.number().int().min(0).max(6),
    startMinute: z.number().int().min(0).max(1439),
    endMinute: z.number().int().min(1).max(1440),
    timezone: z.string().max(64).default('UTC'),
  })).max(50).parse(req.body?.slots ?? []);
  await prisma.$transaction(async (tx) => {
    await tx.availabilitySlot.deleteMany({ where: { creatorId: creator.id } });
    if (slots.length) await tx.availabilitySlot.createMany({ data: slots.map((s) => ({ ...s, creatorId: creator.id })) });
  });
  res.json({ ok: true });
});

// Admin: approve creator profiles
creatorsRouter.post('/admin/:userId/approve', requireAuth, requireRole('ADMIN'), async (req: Request, res: Response) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
  const creator = await prisma.creatorProfile.findUnique({ where: { userId } });
  if (!creator) throw new HttpError(404, 'NOT_FOUND', 'Creator profile not found');
  await prisma.creatorProfile.update({
    where: { id: creator.id },
    data: { status: 'VERIFIED', approvedAt: new Date(), approvedById: req.userId },
  });
  await prisma.auditLog.create({
    data: { actorId: req.userId, action: 'CREATOR_APPROVED', entityType: 'User', entityId: userId },
  });
  res.json({ ok: true });
});

creatorsRouter.get('/admin/pending', requireAuth, requireRole('ADMIN'), async (_req: Request, res: Response) => {
  const pending = await prisma.creatorProfile.findMany({
    where: { status: 'PENDING' },
    include: { user: { select: { id: true, profile: { select: { username: true, displayName: true } }, verification: { select: { status: true } } } } },
  });
  res.json({ items: pending });
});
