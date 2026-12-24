import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { purchaseSchema, creditPackageSchema } from '@promeethub/validation';
import { validateBody } from '../../middleware/validate.js';
import { requireAuth, requireRole } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { payments, providerChargeAmount } from '../../infrastructure/payments.js';
import { postTransaction, getOrCreateWallet } from '../wallets/ledger.js';
import { HttpError } from '../../middleware/error.js';
import { env } from '../../config/env.js';
import { createHash } from 'node:crypto';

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
    orderId: order.id,
    packageId,
    credits: chosen.credits,
    amountUsdCents: chosen.priceUsdCents,
  });

  if (result.status === 'COMPLETED') {
    await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.update({
        where: { id: order.id },
        data: { status: 'COMPLETED', providerRef: result.providerRef, externalReference: result.externalReference ?? order.id, completedAt: new Date() },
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
    await prisma.paymentOrder.update({
      where: { id: order.id },
      data: {
        providerRef: result.providerRef,
        externalReference: result.externalReference ?? order.id,
        expiresAt: new Date(Date.now() + 30 * 60 * 1000),
      },
    });
  }

  res.status(201).json({ order: { id: order.id, status: result.status, credits: chosen.credits }, checkoutUrl: result.checkoutUrl });
});

paymentsRouter.get('/orders', requireAuth, async (req: Request, res: Response) => {
  const orders = await prisma.paymentOrder.findMany({
    where: { userId: req.userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
  res.json({ items: orders });
});

// Single order status — used by the checkout return page to confirm payment state.
paymentsRouter.get('/orders/:id', requireAuth, async (req: Request, res: Response) => {
  const order = await prisma.paymentOrder.findFirst({
    where: { id: req.params.id, userId: req.userId },
  });
  if (!order) throw new HttpError(404, 'ORDER_NOT_FOUND', 'Order not found');
  res.json({ order });
});

// Admin: manage credit packages
paymentsRouter.post('/admin/packages', requireAuth, requireRole('ADMIN'), validateBody(creditPackageSchema), async (req: Request, res: Response) => {
  const data = req.body as z.infer<typeof creditPackageSchema>;
  const pkg = await prisma.creditPackage.upsert({
    where: { id: data.id },
    create: { id: data.id, credits: data.credits, priceUsdCents: data.priceUsdCents, label: data.label, active: data.active ?? true },
    update: { credits: data.credits, priceUsdCents: data.priceUsdCents, label: data.label, active: data.active ?? true },
  });
  await prisma.auditLog.create({
    data: {
      actorId: req.userId,
      action: 'CREDIT_PACKAGE_UPDATED',
      entityType: 'CreditPackage',
      entityId: pkg.id,
      metadata: { credits: data.credits, priceUsdCents: data.priceUsdCents, label: data.label, active: data.active ?? true },
    },
  });
  res.json({ package: pkg });
});

paymentsRouter.get('/admin/packages', requireAuth, requireRole('ADMIN'), async (_req: Request, res: Response) => {
  const packages = await prisma.creditPackage.findMany({ orderBy: { priceUsdCents: 'asc' } });
  res.json({ packages });
});

// Admin: list payment orders (MP visibility + historical records)
paymentsRouter.get('/admin/orders', requireAuth, requireRole('ADMIN'), async (req: Request, res: Response) => {
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const provider = typeof req.query.provider === 'string' ? req.query.provider : undefined;
  const orders = await prisma.paymentOrder.findMany({
    where: {
      ...(status ? { status } : {}),
      ...(provider ? { provider } : {}),
    },
    orderBy: { createdAt: 'desc' },
    take: 200,
  });
  const users = await prisma.user.findMany({
    where: { id: { in: [...new Set(orders.map((o) => o.userId))] } },
    select: { id: true, email: true, profile: { select: { username: true, displayName: true } } },
  });
  const byId = new Map(users.map((u) => [u.id, u]));
  res.json({
    items: orders.map((o) => ({ ...o, user: byId.get(o.userId) ?? null })),
  });
});

// Webhook stub — real providers must verify signatures before this is enabled
paymentsRouter.post('/webhooks/:provider', async (req: Request, res: Response) => {
  if (req.params.provider !== payments.name) {
    return res.status(404).json({ code: 'PROVIDER_NOT_FOUND', message: 'Unknown provider' });
  }
  if (!payments.verifyWebhook) {
    return res.status(501).json({ code: 'NOT_IMPLEMENTED', message: 'Webhook not supported by current provider' });
  }

  // Mercado Pago also notifies merchant_order and other topics — only payment
  // events carry a payment id we can verify. Ack and ignore the rest so MP
  // does not retry them forever. Checked before signature verification: these
  // events mutate nothing, and some MP topics are not signed.
  const body = req.body as { type?: string; topic?: string; data?: { id?: string } };
  const topic = body.type ?? body.topic ?? (req.query.type as string | undefined) ?? (req.query.topic as string | undefined);
  if (topic && topic !== 'payment') {
    return res.json({ ok: true, ignored: topic });
  }

  const ok = await payments.verifyWebhook(
    req.body,
    req.headers['x-signature'] as string | undefined,
    req.headers['x-request-id'] as string | undefined,
  );
  if (!ok) return res.status(401).json({ code: 'INVALID_SIGNATURE', message: 'Invalid webhook signature' });

  const eventId = body.data?.id;
  if (!eventId) return res.status(400).json({ code: 'INVALID_EVENT', message: 'Missing payment reference' });

  if (!env.MERCADOPAGO_ACCESS_TOKEN) {
    return res.status(503).json({ code: 'PROVIDER_NOT_CONFIGURED', message: 'Payment provider is not configured' });
  }
  const paymentRes = await fetch(`https://api.mercadopago.com/v1/payments/${eventId}`, {
    headers: { Authorization: `Bearer ${env.MERCADOPAGO_ACCESS_TOKEN}` },
  });
  if (!paymentRes.ok) return res.status(502).json({ code: 'PROVIDER_LOOKUP_FAILED', message: 'Could not verify payment' });
  const payment = await paymentRes.json() as {
    id: number;
    status: string;
    status_detail?: string;
    external_reference?: string;
    transaction_amount?: number;
    currency_id?: string;
  };
  const orderId = payment.external_reference;
  if (!orderId) return res.status(400).json({ code: 'MISSING_EXTERNAL_REFERENCE', message: 'Payment has no ProMeetHub order reference' });
  const order = await prisma.paymentOrder.findUnique({ where: { id: orderId } });
  if (!order) return res.status(404).json({ code: 'ORDER_NOT_FOUND', message: 'ProMeetHub order not found' });

  const payloadHash = createHash('sha256').update(JSON.stringify(req.body)).digest('hex');
  await prisma.$transaction(async (tx) => {
    await tx.paymentEvent.upsert({
      where: { provider_providerEventId: { provider: payments.name, providerEventId: String(payment.id) } },
      create: {
        orderId: order.id,
        provider: payments.name,
        eventType: payment.status,
        providerEventId: String(payment.id),
        payloadHash,
        processed: true,
      },
      update: { eventType: payment.status, payloadHash, processed: true },
    });
  });

  const expectedAmount = providerChargeAmount(order.amountUsdCents);
  if (payment.currency_id !== env.MERCADOPAGO_CURRENCY
    || typeof payment.transaction_amount !== 'number'
    || Math.abs(payment.transaction_amount - expectedAmount) > 0.001) {
    await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED' } });
    return res.status(422).json({ code: 'PAYMENT_MISMATCH', message: 'Payment amount or currency mismatch' });
  }

  if (payment.status === 'approved') {
    await prisma.$transaction(async (tx) => {
      await tx.paymentOrder.updateMany({
        where: { id: order.id, status: { not: 'COMPLETED' } },
        data: { status: 'COMPLETED', providerRef: String(payment.id), completedAt: new Date(), webhookCount: { increment: 1 } },
      });
    });
    await postTransaction({
      userId: order.userId,
      type: 'PURCHASE',
      amount: order.credits,
      idempotencyKey: `purchase:${order.id}`,
      reference: order.id,
      metadata: { packageId: order.packageId, amountUsdCents: order.amountUsdCents, provider: payments.name, paymentId: payment.id },
    });
    const wallet = await getOrCreateWallet(order.userId);
    const { emitWalletUpdate } = await import('../wallets/routes.js');
    emitWalletUpdate(order.userId, wallet.balance, wallet.pending);
  } else if (payment.status === 'rejected' || payment.status === 'cancelled') {
    await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: 'FAILED' } });
  } else if (payment.status === 'refunded' || payment.status === 'charged_back') {
    const nextStatus = payment.status === 'refunded' ? 'REFUNDED' : 'CHARGEBACK';
    // Reverse the credited coins exactly once, only if the order was completed.
    const { count } = await prisma.paymentOrder.updateMany({
      where: { id: order.id, status: 'COMPLETED' },
      data: { status: nextStatus },
    });
    if (count > 0) {
      try {
        await postTransaction({
          userId: order.userId,
          type: 'REFUND',
          amount: -order.credits,
          idempotencyKey: `reversal:${order.id}`,
          reference: order.id,
          metadata: { reason: payment.status, paymentId: payment.id },
        });
      } catch (err) {
        // User may have already spent the credits — flag for manual review instead of failing the webhook.
        await prisma.auditLog.create({
          data: {
            actorId: null,
            action: 'REFUND_REVERSAL_FAILED',
            entityType: 'PaymentOrder',
            entityId: order.id,
            metadata: { error: err instanceof Error ? err.message : String(err), paymentId: payment.id },
          },
        });
      }
      const wallet = await getOrCreateWallet(order.userId);
      const { emitWalletUpdate } = await import('../wallets/routes.js');
      emitWalletUpdate(order.userId, wallet.balance, wallet.pending);
    } else {
      await prisma.paymentOrder.update({ where: { id: order.id }, data: { status: nextStatus } });
    }
  }

  res.json({ ok: true });
});

/** Expire provider orders whose checkout window elapsed. Cash orders have no expiresAt. */
export async function sweepExpiredPaymentOrders(): Promise<void> {
  await prisma.paymentOrder.updateMany({
    where: { status: 'PENDING', expiresAt: { lt: new Date() } },
    data: { status: 'EXPIRED' },
  });
}
