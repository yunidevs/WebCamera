import { prisma } from '../../infrastructure/prisma.js';
import type { TransactionType } from '@promeethub/types';
import { HttpError } from '../../middleware/error.js';

export function completeBillableMinutes(elapsedSeconds: number) {
  return Math.max(0, Math.floor(elapsedSeconds / 60));
}

export async function getOrCreateWallet(userId: string) {
  return prisma.wallet.upsert({
    where: { userId },
    create: { userId, balance: 0, pending: 0 },
    update: {},
  });
}

/**
 * Append an immutable ledger entry and update the wallet balance.
 * Balances are never modified without a transaction row (spec §6.4).
 */
export async function postTransaction(params: {
  userId: string;
  type: TransactionType;
  amount: number; // credits; + credit, - debit
  idempotencyKey: string;
  reference?: string;
  status?: 'PENDING' | 'COMPLETED' | 'FAILED' | 'REVERSED';
  metadata?: Record<string, unknown>;
}) {
  const existing = await prisma.walletTransaction.findUnique({
    where: { idempotencyKey: params.idempotencyKey },
  });
  if (existing) return existing;

  return prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.upsert({
      where: { userId: params.userId },
      create: { userId: params.userId, balance: 0, pending: 0 },
      update: {},
    });
    const balanceAfter = wallet.balance + params.amount;
    if (balanceAfter < 0) {
      throw new HttpError(402, 'INSUFFICIENT_CREDITS', 'Insufficient credits');
    }
    const updated = await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: balanceAfter },
    });
    const txn = await tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: params.type,
        status: params.status ?? 'COMPLETED',
        amount: params.amount,
        balanceAfter: updated.balance,
        reference: params.reference,
        idempotencyKey: params.idempotencyKey,
        metadata: params.metadata as never,
      },
    });
    return txn;
  });
}

export async function reserveCredits(userId: string, amount: number, reference: string) {
  return prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.findUnique({ where: { userId } });
    if (!wallet || wallet.balance - wallet.pending < amount) {
      throw new HttpError(402, 'INSUFFICIENT_CREDITS', 'Insufficient available credits');
    }
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { pending: { increment: amount } },
    });
    const balanceAfter = wallet.balance; // reservation doesn't change balance, only pending
    return tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'CREDIT_RESERVATION',
        status: 'PENDING',
        amount: -amount,
        balanceAfter,
        reference,
        idempotencyKey: `reserve:${reference}`,
      },
    });
  });
}

export async function releaseReservation(userId: string, amount: number, reference: string) {
  return prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.findUnique({ where: { userId } });
    if (!wallet) return null;
    await tx.wallet.update({
      where: { id: wallet.id },
      data: { pending: { decrement: amount } },
    });
    return tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'CREDIT_RESERVATION',
        status: 'REVERSED',
        amount,
        balanceAfter: wallet.balance,
        reference,
        idempotencyKey: `release:${reference}`,
      },
    });
  });
}

export async function chargeBillingInterval(params: {
  requesterId: string;
  creatorId: string;
  privateSessionId: string;
  credits: number;
  intervalStart: Date;
  intervalEnd: Date;
  secondsBilled: number;
  commissionPercent: number;
}) {
  if (params.credits <= 0) return { charged: 0, creatorShare: 0, commission: 0 };
  const idempotencyKey = `billing:${params.privateSessionId}:${params.intervalEnd.toISOString()}`;
  const existing = await prisma.privateSessionBillingRecord.findUnique({ where: { idempotencyKey } });
  if (existing) return { charged: existing.creditsBilled, creatorShare: 0, commission: 0 };

  return prisma.$transaction(async (tx) => {
    const requester = await tx.wallet.findUnique({ where: { userId: params.requesterId } });
    if (!requester || requester.balance < params.credits) {
      throw new HttpError(402, 'INSUFFICIENT_CREDITS', 'Insufficient credits for the next billing interval');
    }

    await tx.wallet.update({
      where: { id: requester.id },
      data: {
        balance: { decrement: params.credits },
        pending: { decrement: Math.min(requester.pending, params.credits) },
      },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: requester.id,
        type: 'SESSION_CHARGE',
        amount: -params.credits,
        balanceAfter: requester.balance - params.credits,
        reference: params.privateSessionId,
        idempotencyKey,
      },
    });

    const commission = Math.round((params.credits * params.commissionPercent) / 100);
    const creatorShare = params.credits - commission;
    const creator = await tx.wallet.upsert({
      where: { userId: params.creatorId },
      create: { userId: params.creatorId, balance: 0, pending: 0 },
      update: {},
    });
    const creatorUpdated = await tx.wallet.update({
      where: { id: creator.id },
      data: { balance: { increment: creatorShare } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: creator.id,
        type: 'CREATOR_EARNING',
        amount: creatorShare,
        balanceAfter: creatorUpdated.balance,
        reference: params.privateSessionId,
        idempotencyKey: `${idempotencyKey}:earning`,
      },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: requester.id,
        type: 'PLATFORM_COMMISSION',
        amount: -commission,
        balanceAfter: requester.balance - params.credits,
        reference: params.privateSessionId,
        idempotencyKey: `${idempotencyKey}:commission`,
        metadata: { creatorShare, commissionPercent: params.commissionPercent },
      },
    });
    await tx.privateSessionBillingRecord.create({
      data: {
        privateSessionId: params.privateSessionId,
        intervalStart: params.intervalStart,
        intervalEnd: params.intervalEnd,
        secondsBilled: params.secondsBilled,
        creditsBilled: params.credits,
        idempotencyKey,
      },
    });
    await tx.privateSession.update({
      where: { id: params.privateSessionId },
      data: {
        billedCredits: { increment: params.credits },
        lastBilledAt: params.intervalEnd,
      },
    });
    return { charged: params.credits, creatorShare, commission };
  }, { isolationLevel: 'Serializable' });
}

/** Charge reserved credits: decrement balance+pending, write SESSION_CHARGE + splits. */
export async function settleCharge(params: {
  requesterId: string;
  creatorId: string;
  credits: number;
  reference: string; // privateSessionId
  commissionPercent: number;
}) {
  const { requesterId, creatorId, credits, reference, commissionPercent } = params;
  const commission = Math.round((credits * commissionPercent) / 100);
  const creatorShare = credits - commission;

  return prisma.$transaction(async (tx) => {
    // Requester debit
    const reqWallet = await tx.wallet.findUnique({ where: { userId: requesterId } });
    if (!reqWallet || reqWallet.balance < credits) {
      throw new HttpError(402, 'INSUFFICIENT_CREDITS', 'Insufficient credits to settle');
    }
    await tx.wallet.update({
      where: { id: reqWallet.id },
      data: { balance: { decrement: credits }, pending: { decrement: Math.min(reqWallet.pending, credits) } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: reqWallet.id,
        type: 'SESSION_CHARGE',
        amount: -credits,
        balanceAfter: reqWallet.balance - credits,
        reference,
        idempotencyKey: `charge:${reference}`,
      },
    });

    // Creator earning (ledger entry on creator wallet; balance credited)
    const creWallet = await tx.wallet.upsert({
      where: { userId: creatorId },
      create: { userId: creatorId, balance: 0, pending: 0 },
      update: {},
    });
    const creUpdated = await tx.wallet.update({
      where: { id: creWallet.id },
      data: { balance: { increment: creatorShare } },
    });
    await tx.walletTransaction.create({
      data: {
        walletId: creWallet.id,
        type: 'CREATOR_EARNING',
        amount: creatorShare,
        balanceAfter: creUpdated.balance,
        reference,
        idempotencyKey: `earning:${reference}`,
      },
    });

    // Platform commission record (tracked on requester's wallet as informational debit split)
    await tx.walletTransaction.create({
      data: {
        walletId: reqWallet.id,
        type: 'PLATFORM_COMMISSION',
        amount: -commission,
        balanceAfter: reqWallet.balance - credits,
        reference,
        idempotencyKey: `commission:${reference}`,
        metadata: { creatorShare, commissionPercent },
      },
    });

    return { charged: credits, creatorShare, commission };
  });
}

export async function refund(params: { userId: string; credits: number; reference: string; reason?: string }) {
  return prisma.$transaction(async (tx) => {
    const wallet = await tx.wallet.findUnique({ where: { userId: params.userId } });
    if (!wallet) throw new HttpError(404, 'WALLET_NOT_FOUND', 'Wallet not found');
    const updated = await tx.wallet.update({
      where: { id: wallet.id },
      data: { balance: { increment: params.credits } },
    });
    return tx.walletTransaction.create({
      data: {
        walletId: wallet.id,
        type: 'REFUND',
        amount: params.credits,
        balanceAfter: updated.balance,
        reference: params.reference,
        idempotencyKey: `refund:${params.reference}`,
        metadata: params.reason ? { reason: params.reason } : undefined,
      },
    });
  });
}
