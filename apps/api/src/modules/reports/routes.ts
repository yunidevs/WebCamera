import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { reportSchema, paginationSchema } from '@promeethub/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { HttpError } from '../../middleware/error.js';
import { strictLimiter } from '../../middleware/rateLimit.js';

export const reportsRouter: Router = Router();

reportsRouter.post('/', requireAuth, strictLimiter, validateBody(reportSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof reportSchema>;
  if (data.reportedUserId === req.userId) throw new HttpError(400, 'CANNOT_REPORT_SELF', 'Cannot report yourself');
  const target = await prisma.user.findUnique({ where: { id: data.reportedUserId }, select: { id: true } });
  if (!target) throw new HttpError(404, 'NOT_FOUND', 'User not found');

  const report = await prisma.$transaction(async (tx) => {
    const r = await tx.report.create({
      data: {
        reporterId: req.userId!,
        reportedId: data.reportedUserId,
        sessionId: data.sessionId,
        category: data.category,
        description: data.description,
      },
    });
    await tx.moderationCase.create({
      data: {
        reportId: r.id,
        priority: data.category === 'UNDERAGE' ? 'URGENT' : 'NORMAL',
      },
    });
    return r;
  });
  res.status(201).json({ report: { id: report.id, status: report.status } });
});

reportsRouter.get('/mine', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.report.findMany({
      where: { reporterId: req.userId },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { reported: { select: { id: true, profile: { select: { username: true, displayName: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.report.count({ where: { reporterId: req.userId } }),
  ]);
  res.json({
    items: items.map((r) => ({
      id: r.id, category: r.category, status: r.status, createdAt: r.createdAt,
      reportedUser: { username: r.reported.profile?.username, displayName: r.reported.profile?.displayName },
    })),
    total, page, pageSize,
  });
});

// Moderation queue — moderators/admins only
reportsRouter.get('/queue', requireAuth, requireRole('MODERATOR', 'ADMIN'), validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.report.findMany({
      where: { status: { in: ['OPEN', 'IN_REVIEW'] } },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        reporter: { select: { id: true, profile: { select: { username: true } } } },
        reported: { select: { id: true, profile: { select: { username: true, displayName: true } } } },
      },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.report.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
  ]);
  res.json({
    items: items.map((r) => ({
      id: r.id, category: r.category, description: r.description, status: r.status, createdAt: r.createdAt,
      reporter: r.reporter.profile?.username, reported: r.reported.profile?.displayName ?? r.reported.profile?.username,
    })),
    total, page, pageSize,
  });
});

reportsRouter.patch('/:id/status', requireAuth, requireRole('MODERATOR', 'ADMIN'), async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const { status } = z.object({ status: z.enum(['IN_REVIEW', 'RESOLVED', 'DISMISSED']) }).parse(req.body);
  const report = await prisma.report.update({ where: { id }, data: { status, resolvedAt: status === 'IN_REVIEW' ? null : new Date() } });
  res.json({ report });
});
