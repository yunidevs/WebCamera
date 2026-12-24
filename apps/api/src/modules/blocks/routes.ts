// Blocks: prevent matching and interaction between users (spec §7).
import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { blockSchema } from '@promeethub/validation';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { HttpError } from '../../middleware/error.js';

export const blocksRouter: Router = Router();

export async function areBlocked(a: string, b: string): Promise<boolean> {
  const block = await prisma.block.findFirst({
    where: {
      OR: [
        { blockerId: a, blockedId: b },
        { blockerId: b, blockedId: a },
      ],
    },
  });
  return !!block;
}

blocksRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  const blocks = await prisma.block.findMany({
    where: { blockerId: req.userId },
    include: { blocked: { select: { id: true, profile: { select: { username: true, displayName: true, avatarUrl: true } } } } },
    orderBy: { createdAt: 'desc' },
  });
  res.json({
    items: blocks.map((b) => ({
      id: b.id,
      userId: b.blockedId,
      username: b.blocked.profile?.username,
      displayName: b.blocked.profile?.displayName,
      avatarUrl: b.blocked.profile?.avatarUrl,
      createdAt: b.createdAt,
    })),
  });
});

blocksRouter.post('/', requireAuth, validateBody(blockSchema), async (req: Request, res: Response) => {
  const { userId } = req.body as z.infer<typeof blockSchema>;
  if (userId === req.userId) throw new HttpError(400, 'CANNOT_BLOCK_SELF', 'Cannot block yourself');
  const target = await prisma.user.findUnique({ where: { id: userId }, select: { id: true } });
  if (!target) throw new HttpError(404, 'NOT_FOUND', 'User not found');
  await prisma.block.upsert({
    where: { blockerId_blockedId: { blockerId: req.userId!, blockedId: userId } },
    create: { blockerId: req.userId!, blockedId: userId },
    update: {},
  });
  res.status(201).json({ ok: true });
});

blocksRouter.delete('/:userId', requireAuth, async (req: Request, res: Response) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.params);
  await prisma.block.deleteMany({ where: { blockerId: req.userId, blockedId: userId } });
  res.json({ ok: true });
});
