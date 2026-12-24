import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { paginationSchema } from '@promeethub/validation';
import { validateQuery } from '../../middleware/validate.js';
import { z } from 'zod';

export const notificationsRouter: Router = Router();

notificationsRouter.get('/', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total, unread] = await Promise.all([
    prisma.notification.findMany({
      where: { userId: req.userId },
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.notification.count({ where: { userId: req.userId } }),
    prisma.notification.count({ where: { userId: req.userId, readAt: null } }),
  ]);
  res.json({ items, total, unread, page, pageSize });
});

notificationsRouter.post('/:id/read', requireAuth, async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  await prisma.notification.updateMany({ where: { id, userId: req.userId, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});

notificationsRouter.post('/read-all', requireAuth, async (req: Request, res: Response) => {
  await prisma.notification.updateMany({ where: { userId: req.userId, readAt: null }, data: { readAt: new Date() } });
  res.json({ ok: true });
});
