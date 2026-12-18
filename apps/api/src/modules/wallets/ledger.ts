import { prisma } from '../../infrastructure/prisma.js';
import type { TransactionType } from '@vynk/types';
import { HttpError } from '../../middleware/error.js';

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
