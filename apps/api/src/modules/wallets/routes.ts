import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { paginationSchema } from '@promeethub/validation';
import { validateQuery } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { getOrCreateWallet } from './ledger.js';
import { SOCKET_EVENTS } from '@promeethub/shared';
import { getIo } from '../../infrastructure/socket.js';

export const walletRouter: Router = Router();

walletRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  const wallet = await getOrCreateWallet(req.userId!);
  res.json({ wallet: { balance: wallet.balance, pending: wallet.pending } });
});

walletRouter.get('/transactions', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const wallet = await getOrCreateWallet(req.userId!);
  const [items, total] = await Promise.all([
    prisma.walletTransaction.findMany({
      where: { walletId: wallet.id },
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
    }),
    prisma.walletTransaction.count({ where: { walletId: wallet.id } }),
  ]);
  res.json({ items, total, page, pageSize });
});

walletRouter.get('/earnings', requireAuth, async (req: Request, res: Response) => {
  const wallet = await prisma.wallet.findUnique({ where: { userId: req.userId } });
  if (!wallet) return res.json({ earnings: [] });
  const earnings = await prisma.walletTransaction.findMany({
    where: { walletId: wallet.id, type: 'CREATOR_EARNING', status: 'COMPLETED' },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });
  const total = earnings.reduce((s, e) => s + e.amount, 0);
  res.json({ total, items: earnings });
});

// Notify connected clients of balance change
export function emitWalletUpdate(userId: string, balance: number, pending: number) {
  try {
    getIo()?.to(`user:${userId}`).emit(SOCKET_EVENTS.WALLET_UPDATED, { balance, pending });
  } catch {
    /* socket not initialized */
  }
}
