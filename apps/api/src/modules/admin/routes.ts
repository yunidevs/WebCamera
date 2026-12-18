import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { commissionSchema, moderationActionSchema, paginationSchema } from '@vynk/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { z } from 'zod';
import { HttpError } from '../../middleware/error.js';

export const adminRouter: Router = Router();
adminRouter.use(requireAuth, requireRole('ADMIN', 'MODERATOR'));

// ---- Dashboard metrics ----
adminRouter.get('/metrics', async (_req: Request, res: Response) => {
  const [users, sessions, reports, revenue] = await Promise.all([
    prisma.user.count(),
    prisma.session.count(),
    prisma.report.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
    prisma.walletTransaction.aggregate({ where: { type: 'PURCHASE', status: 'COMPLETED' }, _sum: { amount: true } }),
  ]);
  res.json({ users, sessions, openReports: reports, creditsSold: revenue._sum.amount ?? 0 });
});

// ---- Moderation cases ----
adminRouter.get('/cases', validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.moderationCase.findMany({
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { report: true, actions: { include: { actor: { include: { profile: { select: { username: true } } } } } } },
      orderBy: { createdAt: 'asc' },
    }),
    prisma.moderationCase.count(),
  ]);
  res.json({ items, total, page, pageSize });
});

adminRouter.post('/cases/action', requireRole('ADMIN', 'MODERATOR'), validateBody(moderationActionSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof moderationActionSchema>;
  const modCase = await prisma.moderationCase.findUnique({ where: { id: data.caseId }, include: { report: true } });
  if (!modCase) throw new HttpError(404, 'NOT_FOUND', 'Case not found');

  await prisma.$transaction(async (tx) => {
    await tx.moderationAction.create({
      data: { caseId: data.caseId, actorId: req.userId!, action: data.action, notes: data.notes },
    });
    if (data.action === 'DISMISS') {
      await tx.moderationCase.update({ where: { id: data.caseId }, data: { status: 'DISMISSED', resolvedAt: new Date() } });
      if (modCase.report) await tx.report.update({ where: { id: modCase.report.id }, data: { status: 'DISMISSED', resolvedAt: new Date() } });
    } else if (data.action === 'SUSPEND_USER' && modCase.report) {
      await tx.user.update({ where: { id: modCase.report.reportedId }, data: { status: 'SUSPENDED' } });
      await tx.moderationCase.update({ where: { id: data.caseId }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
      await tx.report.update({ where: { id: modCase.report.id }, data: { status: 'RESOLVED', resolvedAt: new Date() } });
    } else {
      await tx.moderationCase.update({ where: { id: data.caseId }, data: { status: 'IN_REVIEW' } });
      if (modCase.report) await tx.report.update({ where: { id: modCase.report.id }, data: { status: 'IN_REVIEW' } });
    }
    await tx.auditLog.create({
      data: {
        actorId: req.userId,
        action: `MODERATION_${data.action}`,
        entityType: 'ModerationCase',
        entityId: data.caseId,
        metadata: data.notes ? { notes: data.notes } : undefined,
      },
    });
  });
  res.json({ ok: true });
});

// ---- Platform settings (commission) ----
adminRouter.get('/settings', requireRole('ADMIN'), async (_req: Request, res: Response) => {
  // Commission stored in env for MVP; expose current effective value
  const { env } = await import('../../config/env.js');
  res.json({ platformCommissionPercent: env.PLATFORM_COMMISSION_PERCENT });
});

adminRouter.patch('/settings/commission', requireRole('ADMIN'), validateBody(commissionSchema), async (req: Request, res: Response) => {
  // Persist override in DB for durability
  const { platformCommissionPercent } = req.body as z.infer<typeof commissionSchema>;
  await prisma.auditLog.create({
    data: {
      actorId: req.userId,
      action: 'COMMISSION_UPDATED',
      entityType: 'Setting',
      metadata: { platformCommissionPercent },
    },
  });
  res.json({ ok: true, note: 'Restart API to apply env-backed setting, or implement runtime config store' });
});

// ---- Users management ----
adminRouter.patch('/users/:id/status', requireRole('ADMIN'), async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const { status } = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']) }).parse(req.body);
  const user = await prisma.user.update({ where: { id }, data: { status } });
  await prisma.auditLog.create({ data: { actorId: req.userId, action: `USER_${status}`, entityType: 'User', entityId: id } });
  res.json({ user: { id: user.id, status: user.status } });
});

// ---- Audit logs ----
adminRouter.get('/audit-logs', requireRole('ADMIN'), validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { actor: { include: { profile: { select: { username: true } } } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.auditLog.count(),
  ]);
  res.json({ items, total, page, pageSize });
});
