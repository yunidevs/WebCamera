import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { purchaseSchema, creditPackageSchema } from '@vynk/validation';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { payments } from '../../infrastructure/payments.js';
import { postTransaction, getOrCreateWallet } from '../wallets/ledger.js';
import { HttpError } from '../../middleware/error.js';
import { env } from '../../config/env.js';

export const paymentsRouter: Router = Router();

// List active credit packages (server is source of truth for prices)
paymentsRouter.get('/packages', async (_req: Request, res: Response) => {
  const dbPackages = await prisma.creditPackage.findMany({ where: { active: true } });
  const packages = dbPackages.length
    ? dbPackages.map((p) => ({ id: p.id, credits: p.credits, priceUsdCents: p.priceUsdCents, label: p.label, active: p.active }))
    : payments.getPackages();
  res.json({ packages, mode: env.PAYMENTS_MODE });
});

paymentsRouter.post('/purchase', requireAuth, validateBody(purchaseSchema), async (req: Request, res: Response) => {
  const { packageId } = req.body as z.infer<typeof purchaseSchema>;
  const pkg = await prisma.creditPackage.findUnique({ where: { id: packageId } });
  const fallback = payments.getPackages().find((p) => p.id === packageId);
  const chosen = pkg ?? (fallback as { id: string; credits: number; priceUsdCents: number } | undefined);
  if (!chosen || (pkg && !pkg.active)) throw new HttpError(404, 'PACKAGE_NOT_FOUND', 'Credit package not found');

  const order = await prisma.paymentOrder.create({
    data: {
      userId: req.userId!,
      packageId,
      credits: chosen.credits,
      amountUsdCents: chosen.priceUsdCents,
      status: 'PENDING',
      provider: payments.name,
    },
  });

  const result = await payments.createOrder({
    userId: req.userId!,
    packageId,
    credits: chosen.credits,
    amountUsdCents: chosen.priceUsdCents,
  });

  if (result.status === 'COMPLETED') {
    await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'COMPLETED', providerRef: result.providerRef, completedAt: new Date() },
      });
    });
    await postTransaction({
      userId: req.userId!,
      type: 'PURCHASE',
      amount: chosen.credits,
      idempotencyKey: `purchase:${order.id}`,
      reference: order.id,
      metadata: { packageId, amountUsdCents: chosen.priceUsdCents, provider: payments.name },
    });
    const wallet = await getOrCreateWallet(req.userId!);
    const { emitWalletUpdate } = await import('../wallets/routes.js');
    emitWalletUpdate(req.userId!, wallet.balance, wallet.pending);
  } else {
    await prisma.paymentOrder.update({ where: { id: order.id }, data: { providerRef: result.providerRef } });
  }

  res.status(201).json({ order: { id: order.id, status: result.status, credits: chosen.credits } });
});

paymentsRouter.get('/orders', requireAuth, async (req: Request, res: Response) => {
  const orders = await prisma.paymentOrder.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ items: orders });
});

// Admin: manage credit packages
paymentsRouter.post('/admin/packages', requireAuth, requireRole('ADMIN'), validateBody(creditPackageSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof creditPackageSchema>;
  const pkg = await prisma.creditPackage.upsert({
    where: { id: data.id },
    create: { id: data.id, credits: data.credits, priceUsdCents: data.priceUsdCents, label: data.label, active: data.active ?? true },
    update: { credits: data.credits, priceUsdCents: data.priceUsdCents, label: data.label, active: data.active ?? true },
  });
  res.json({ package: pkg });
});

paymentsRouter.get('/admin/packages', requireAuth, requireRole('ADMIN'), async (_req: Request, res: Response) => {
  const packages = await prisma.creditPackage.findMany({ orderBy: { priceUsdCents: 'asc' } });
  res.json({ packages });
});

// Webhook stub — real providers must verify signatures before this is enabled
paymentsRouter.post('/webhooks/:provider', async (req: Request, res: Response) => {
  if (!payments.verifyWebhook) {
    return res.status(501).json({ code: 'NOT_IMPLEMENTED', message: 'Webhook not supported by current provider' });
  }
  const ok = await payments.verifyWebhook(req.body, req.headers['x-signature'] as string | undefined);
  if (!ok) return res.status(401).json({ code: 'INVALID_SIGNATURE', message: 'Invalid webhook signature' });
  res.json({ ok: true });
});
