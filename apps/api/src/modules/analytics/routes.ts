import { Router } from 'express';
import type { Request, Response } from 'express';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';

export const analyticsRouter: Router = Router();

// Basic product metrics (no invasive tracking — spec §13)
analyticsRouter.get('/overview', requireAuth, requireRole('ADMIN'), async (_req: Request, res: Response) => {
  const now = new Date();
  const dayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
  const weekAgo = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);

  const [
    totalUsers,
    newUsers24h,
    newUsers7d,
    activeSessions,
    completedCalls,
    avgCallDuration,
    totalReports,
    creditsPurchased,
    sessionsByType,
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { createdAt: { gte: dayAgo } } }),
    prisma.user.count({ where: { createdAt: { gte: weekAgo } } }),
    prisma.session.count({ where: { status: 'ACTIVE' } }),
    prisma.session.count({ where: { status: 'ENDED', endedAt: { not: null } } }),
    (async () => {
      const sessions = await prisma.session.findMany({
        where: { status: 'ENDED', startedAt: { not: null }, endedAt: { not: null } },
        select: { startedAt: true, endedAt: true },
        take: 500,
      });
      if (!sessions.length) return 0;
      const total = sessions.reduce((s, x) => s + ((x.endedAt!.getTime() - x.startedAt!.getTime()) / 1000), 0);
      return Math.round(total / sessions.length);
    })(),
    prisma.report.count(),
    prisma.walletTransaction.aggregate({ where: { type: 'PURCHASE', status: 'COMPLETED' }, _sum: { amount: true } }),
    prisma.session.groupBy({ by: ['type'], _count: true }),
  ]);

  res.json({
    totalUsers,
    newUsers24h,
    newUsers7d,
    activeSessions,
    completedCalls,
    avgCallDurationSec: avgCallDuration,
    totalReports,
    creditsSold: creditsPurchased._sum.amount ?? 0,
    sessionsByType: sessionsByType.map((s) => ({ type: s.type, count: s._count })),
  });
});
