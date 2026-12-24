import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { commissionSchema, moderationActionSchema, paginationSchema } from '@promeethub/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { z } from 'zod';
import { HttpError } from '../../middleware/error.js';
import { postTransaction } from '../wallets/ledger.js';

export const adminRouter: Router = Router();
adminRouter.use(requireAuth, requireRole('ADMIN', 'MODERATOR'));

// ---- Dashboard metrics ----
adminRouter.get('/metrics', async (_req: Request, res: Response) => {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const [users, sessions, reports, creditsSold, completedOrders, todayOrders, weekOrders, monthOrders,
    consumed, billedRecords, refunds, chargebacks] = await Promise.all([
    prisma.user.count(),
    prisma.session.count(),
    prisma.report.count({ where: { status: { in: ['OPEN', 'IN_REVIEW'] } } }),
    prisma.walletTransaction.aggregate({ where: { type: 'PURCHASE', status: 'COMPLETED' }, _sum: { amount: true } }),
    prisma.paymentOrder.findMany({ where: { status: 'COMPLETED' }, select: { amountUsdCents: true } }),
    prisma.paymentOrder.findMany({ where: { status: 'COMPLETED', completedAt: { gte: today } }, select: { amountUsdCents: true } }),
    prisma.paymentOrder.findMany({ where: { status: 'COMPLETED', completedAt: { gte: weekAgo } }, select: { amountUsdCents: true } }),
    prisma.paymentOrder.findMany({ where: { status: 'COMPLETED', completedAt: { gte: monthStart } }, select: { amountUsdCents: true } }),
    prisma.walletTransaction.aggregate({ where: { type: 'SESSION_CHARGE', status: 'COMPLETED' }, _sum: { amount: true } }),
    prisma.privateSessionBillingRecord.aggregate({ _sum: { secondsBilled: true, creditsBilled: true } }),
    prisma.paymentOrder.count({ where: { status: 'REFUNDED' } }),
    prisma.paymentOrder.count({ where: { status: 'CHARGEBACK' } }),
  ]);
  const sum = (rows: { amountUsdCents: number }[]) => rows.reduce((total, row) => total + row.amountUsdCents, 0);
  res.json({
    users,
    sessions,
    openReports: reports,
    creditsSold: creditsSold._sum.amount ?? 0,
    coinsConsumed: Math.abs(consumed._sum.amount ?? 0),
    minutesBilled: Math.floor((billedRecords._sum.secondsBilled ?? 0) / 60),
    callCreditsBilled: billedRecords._sum.creditsBilled ?? 0,
    purchaseCount: completedOrders.length,
    averageTicketUsdCents: completedOrders.length ? Math.round(sum(completedOrders) / completedOrders.length) : 0,
    revenueTodayUsdCents: sum(todayOrders),
    revenue7dUsdCents: sum(weekOrders),
    revenueMonthUsdCents: sum(monthOrders),
    revenueTotalUsdCents: sum(completedOrders),
    refunds,
    chargebacks,
  });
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
  const { env } = await import('../../config/env.js');
  const setting = await prisma.platformSetting.findUnique({ where: { key: 'platformCommissionPercent' } });
  res.json({
    platformCommissionPercent: typeof setting?.value === 'number'
      ? setting.value
      : env.PLATFORM_COMMISSION_PERCENT,
  });
});

adminRouter.patch('/settings/commission', requireRole('ADMIN'), validateBody(commissionSchema), async (req: Request, res: Response) => {
  const { env } = await import('../../config/env.js');
  const previous = await prisma.platformSetting.findUnique({ where: { key: 'platformCommissionPercent' } });
  const previousValue = typeof previous?.value === 'number' ? previous.value : env.PLATFORM_COMMISSION_PERCENT;
  const { platformCommissionPercent } = req.body as z.infer<typeof commissionSchema>;
  await prisma.$transaction(async (tx) => {
    await tx.platformSetting.upsert({
      where: { key: 'platformCommissionPercent' },
      create: { key: 'platformCommissionPercent', value: platformCommissionPercent, updatedBy: req.userId },
      update: { value: platformCommissionPercent, updatedBy: req.userId },
    });
    await tx.auditLog.create({
      data: {
        actorId: req.userId,
        action: 'COMMISSION_UPDATED',
        entityType: 'Setting',
        entityId: 'platformCommissionPercent',
        metadata: { previousValue, newValue: platformCommissionPercent, reason: 'Administrative configuration update' },
      },
    });
  });
  res.json({ ok: true, platformCommissionPercent });
});

// ---- Users management ----
adminRouter.patch('/users/:id/status', requireRole('ADMIN'), async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const { status } = z.object({ status: z.enum(['ACTIVE', 'SUSPENDED', 'DELETED']) }).parse(req.body);
  const user = await prisma.user.update({ where: { id }, data: { status } });
  await prisma.auditLog.create({ data: { actorId: req.userId, action: `USER_${status}`, entityType: 'User', entityId: id } });
  res.json({ user: { id: user.id, status: user.status } });
});

adminRouter.post('/users/:id/wallet-adjustment', requireRole('ADMIN'), async (req: Request, res: Response) => {
  const { id } = z.object({ id: z.string().uuid() }).parse(req.params);
  const { amount, reason } = z.object({
    amount: z.number().int().refine((value) => value !== 0),
    reason: z.string().min(3).max(500),
  }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { id } });
  if (!user) throw new HttpError(404, 'NOT_FOUND', 'User not found');
  const transaction = await postTransaction({
    userId: id,
    type: 'ADJUSTMENT',
    amount,
    idempotencyKey: `admin-adjustment:${req.userId}:${id}:${Date.now()}`,
    reference: id,
    metadata: { administratorId: req.userId, reason },
  });
  await prisma.auditLog.create({
    data: {
      actorId: req.userId,
      action: 'WALLET_ADJUSTMENT',
      entityType: 'User',
      entityId: id,
      metadata: { amount, reason },
    },
  });
  res.json({ transaction });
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
