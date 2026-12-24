import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { sessionRequestSchema, paginationSchema } from '@promeethub/validation';
import { validateBody, validateQuery } from '../../middleware/validate.js';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { RATE_TIERS, SOCKET_EVENTS, DEFAULT_PLATFORM_COMMISSION_PERCENT } from '@promeethub/shared';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/error.js';
import { reserveCredits, releaseReservation, settleCharge, refund, chargeBillingInterval } from '../wallets/ledger.js';
import { areBlocked } from '../blocks/routes.js';
import { createLiveKitToken } from '../../infrastructure/livekit.js';
import { getIo } from '../../infrastructure/socket.js';

export const privateSessionsRouter: Router = Router();

const RATE_MAP = { BASIC: RATE_TIERS.BASIC, STANDARD: RATE_TIERS.STANDARD, PREMIUM: RATE_TIERS.PREMIUM } as const;

async function getPlatformCommissionPercent() {
  const setting = await prisma.platformSetting.findUnique({ where: { key: 'platformCommissionPercent' } });
  return typeof setting?.value === 'number' ? setting.value : env.PLATFORM_COMMISSION_PERCENT;
}

async function requireVerifiedAdult(userId: string) {
  const v = await prisma.userVerification.findUnique({ where: { userId } });
  if (v?.status !== 'VERIFIED' || !v.ageVerified) {
    throw new HttpError(403, 'AGE_VERIFICATION_REQUIRED', 'Verified adult status required');
  }
}

// Requester creates a session request
privateSessionsRouter.post('/requests', requireAuth, validateBody(sessionRequestSchema), async (req: Request, res: Response) => {
  await requireVerifiedAdult(req.userId!);
  const data = req.body as z.infer<typeof sessionRequestSchema>;

  const creator = await prisma.creatorProfile.findUnique({
    where: { userId: data.creatorId },
    include: { user: { select: { status: true, verification: true } } },
  });
  if (!creator || creator.status !== 'VERIFIED' || !creator.isAvailable || creator.user.status !== 'ACTIVE') {
    throw new HttpError(404, 'CREATOR_NOT_AVAILABLE', 'Creator not available');
  }
  if (creator.user.verification?.status !== 'VERIFIED') {
    throw new HttpError(403, 'CREATOR_NOT_VERIFIED', 'Creator verification incomplete');
  }
  if (await areBlocked(req.userId!, data.creatorId)) {
    throw new HttpError(403, 'BLOCKED', 'Cannot request sessions with this user');
  }

  const rate = RATE_MAP[creator.rateTier as keyof typeof RATE_MAP] ?? RATE_TIERS.STANDARD;
  const totalCredits = rate * data.durationMinutes;

  // Pre-check balance (reservation happens on accept)
  const wallet = await prisma.wallet.findUnique({ where: { userId: req.userId } });
  if (!wallet || wallet.balance - wallet.pending < totalCredits) {
    throw new HttpError(402, 'INSUFFICIENT_CREDITS', `This session requires ${totalCredits} credits`);
  }

  const request = await prisma.privateSessionRequest.create({
    data: {
      requesterId: req.userId!,
      creatorId: data.creatorId,
      durationMinutes: data.durationMinutes,
      message: data.message,
      status: 'PENDING',
    },
  });

  getIo()?.to(`user:${data.creatorId}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_REQUESTED, {
    requestId: request.id,
    requesterId: req.userId,
    durationMinutes: data.durationMinutes,
    totalCredits,
    rateCreditsPerMinute: rate,
  });

  res.status(201).json({ request: { id: request.id, status: request.status, totalCredits, rateCreditsPerMinute: rate } });
});

// Creator accepts → reserve credits, create session + room
privateSessionsRouter.post('/requests/:requestId/accept', requireAuth, async (req: Request, res: Response) => {
  const { requestId } = z.object({ requestId: z.string().uuid() }).parse(req.params);
  const psRequest = await prisma.privateSessionRequest.findUnique({ where: { id: requestId } });
  if (!psRequest || psRequest.creatorId !== req.userId) throw new HttpError(404, 'NOT_FOUND', 'Request not found');
  if (psRequest.status !== 'PENDING') throw new HttpError(409, 'REQUEST_NOT_PENDING', 'Request already handled');

  const creator = await prisma.creatorProfile.findUnique({ where: { userId: req.userId } });
  const rate = RATE_MAP[(creator?.rateTier ?? 'STANDARD') as keyof typeof RATE_MAP] ?? RATE_TIERS.STANDARD;
  const totalCredits = rate * psRequest.durationMinutes;

  await reserveCredits(psRequest.requesterId, totalCredits, requestId);

  const roomName = `private_${psRequest.id.slice(0, 8)}`;
  const result = await prisma.$transaction(async (tx) => {
    const session = await tx.session.create({
      data: {
        type: 'PRIVATE',
        roomName,
        status: 'PENDING',
        participants: { create: [{ userId: psRequest.requesterId }, { userId: psRequest.creatorId }] },
      },
    });
    const privateSession = await tx.privateSession.create({
      data: {
        sessionId: session.id,
        requestId: psRequest.id,
        requesterId: psRequest.requesterId,
        creatorId: psRequest.creatorId,
        rateCreditsPerMinute: rate,
        reservedCredits: totalCredits,
        status: 'RESERVED',
      },
    });
    await tx.privateSessionRequest.update({
      where: { id: requestId },
      data: { status: 'ACCEPTED', respondedAt: new Date() },
    });
    return { session, privateSession };
  });

  getIo()?.to(`user:${psRequest.requesterId}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_ACCEPTED, {
    requestId,
    sessionId: result.session.id,
    roomName,
    privateSessionId: result.privateSession.id,
    rateCreditsPerMinute: rate,
    reservedCredits: totalCredits,
  });

  res.json({ session: { id: result.session.id, roomName }, privateSessionId: result.privateSession.id });
});

privateSessionsRouter.post('/requests/:requestId/reject', requireAuth, async (req: Request, res: Response) => {
  const { requestId } = z.object({ requestId: z.string().uuid() }).parse(req.params);
  const psRequest = await prisma.privateSessionRequest.findUnique({ where: { id: requestId } });
  if (!psRequest || psRequest.creatorId !== req.userId) throw new HttpError(404, 'NOT_FOUND', 'Request not found');
  if (psRequest.status !== 'PENDING') throw new HttpError(409, 'REQUEST_NOT_PENDING', 'Request already handled');
  await prisma.privateSessionRequest.update({
    where: { id: requestId },
    data: { status: 'REJECTED', respondedAt: new Date() },
  });
  getIo()?.to(`user:${psRequest.requesterId}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_REJECTED, { requestId });
  res.json({ ok: true });
});

// Requester cancels before start → release reservation
privateSessionsRouter.post('/requests/:requestId/cancel', requireAuth, async (req: Request, res: Response) => {
  const { requestId } = z.object({ requestId: z.string().uuid() }).parse(req.params);
  const psRequest = await prisma.privateSessionRequest.findUnique({ where: { id: requestId } });
  if (!psRequest || psRequest.requesterId !== req.userId) throw new HttpError(404, 'NOT_FOUND', 'Request not found');
  if (psRequest.status !== 'PENDING') throw new HttpError(409, 'REQUEST_NOT_PENDING', 'Cannot cancel');
  await prisma.privateSessionRequest.update({ where: { id: requestId }, data: { status: 'REJECTED', respondedAt: new Date() } });
  res.json({ ok: true });
});

privateSessionsRouter.get('/requests/incoming', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.privateSessionRequest.findMany({
      where: { creatorId: req.userId, status: 'PENDING' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { requester: { select: { id: true, profile: { select: { username: true, displayName: true, avatarUrl: true } } } }, privateSession: { select: { id: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.privateSessionRequest.count({ where: { creatorId: req.userId, status: 'PENDING' } }),
  ]);
  res.json({ items, total, page, pageSize });
});

privateSessionsRouter.get('/requests/outgoing', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const [items, total] = await Promise.all([
    prisma.privateSessionRequest.findMany({
      where: { requesterId: req.userId },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { creator: { select: { id: true, profile: { select: { username: true, displayName: true } } } }, privateSession: { select: { id: true } } },
      orderBy: { createdAt: 'desc' },
    }),
    prisma.privateSessionRequest.count({ where: { requesterId: req.userId } }),
  ]);
  res.json({ items, total, page, pageSize });
});

// LiveKit token for a private session (either participant)
privateSessionsRouter.post('/:privateSessionId/token', requireAuth, async (req: Request, res: Response) => {
  const { privateSessionId } = z.object({ privateSessionId: z.string().uuid() }).parse(req.params);
  const ps = await prisma.privateSession.findUnique({
    where: { id: privateSessionId },
    include: { session: true },
  });
  if (!ps || (ps.requesterId !== req.userId && ps.creatorId !== req.userId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Session not found');
  }
  if (ps.status === 'CANCELLED') throw new HttpError(409, 'SESSION_CANCELLED', 'Session cancelled');

  // Mark ACTIVE on first token issuance
  if (ps.status === 'RESERVED') {
    await prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.privateSession.update({
        where: { id: ps.id },
        data: { status: 'ACTIVE', startedAt: now, billingStartedAt: now, lastBilledAt: now },
      });
      await tx.session.update({ where: { id: ps.sessionId }, data: { status: 'ACTIVE', startedAt: new Date() } });
    });
    getIo()?.to(`psession:${ps.id}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_STARTED, { privateSessionId: ps.id });
  }

  const user = await prisma.user.findUnique({ where: { id: req.userId }, include: { profile: true } });
  const token = await createLiveKitToken({
    roomName: ps.session.roomName,
    userId: req.userId!,
    displayName: user?.profile?.displayName ?? user?.profile?.username,
  });
  res.json({ token, url: env.LIVEKIT_URL, roomName: ps.session.roomName });
});

// Server-authoritative billing heartbeat; the browser must never calculate charges.
privateSessionsRouter.post('/:privateSessionId/billing', requireAuth, async (req: Request, res: Response) => {
  const { privateSessionId } = z.object({ privateSessionId: z.string().uuid() }).parse(req.params);
  const ps = await prisma.privateSession.findUnique({ where: { id: privateSessionId } });
  if (!ps || ps.requesterId !== req.userId) {
    throw new HttpError(403, 'FORBIDDEN', 'Only the requester is billed');
  }
  if (ps.status !== 'ACTIVE') {
    return res.json({ ok: true, billedCredits: ps.billedCredits, exhausted: false });
  }

  const intervalEnd = new Date();
  const intervalStart = ps.lastBilledAt ?? ps.billingStartedAt ?? ps.startedAt ?? ps.createdAt;
  const elapsedSeconds = Math.max(0, Math.floor((intervalEnd.getTime() - intervalStart.getTime()) / 1000));
  const completeMinutes = Math.floor(elapsedSeconds / 60);
  const credits = completeMinutes * ps.rateCreditsPerMinute;
  if (credits <= 0) {
    return res.json({ ok: true, billedCredits: ps.billedCredits, exhausted: false, elapsedSeconds });
  }

  const maxRemaining = ps.reservedCredits - ps.billedCredits;
  const chargeCredits = Math.min(credits, maxRemaining);
  if (chargeCredits <= 0) {
    return res.json({ ok: true, billedCredits: ps.billedCredits, exhausted: true });
  }

  const wallet = await prisma.wallet.findUnique({ where: { userId: ps.requesterId } });
  if (!wallet || wallet.balance < chargeCredits) {
    return res.json({ ok: true, billedCredits: ps.billedCredits, exhausted: true });
  }

  const charged = await chargeBillingInterval({
    requesterId: ps.requesterId,
    creatorId: ps.creatorId,
    privateSessionId: ps.id,
    credits: chargeCredits,
    intervalStart,
    intervalEnd,
    secondsBilled: completeMinutes * 60,
    commissionPercent: await getPlatformCommissionPercent(),
  });
  const updated = await prisma.wallet.findUnique({ where: { userId: ps.requesterId } });
  getIo()?.to(`user:${ps.requesterId}`).emit(SOCKET_EVENTS.WALLET_UPDATED, {
    balance: updated?.balance ?? 0,
    pending: updated?.pending ?? 0,
  });
  res.json({
    ok: true,
    billedCredits: ps.billedCredits + charged.charged,
    exhausted: ps.billedCredits + charged.charged >= ps.reservedCredits,
  });
});

// End private session → settle billing for elapsed time
privateSessionsRouter.post('/:privateSessionId/end', requireAuth, async (req: Request, res: Response) => {
  const { privateSessionId } = z.object({ privateSessionId: z.string().uuid() }).parse(req.params);
  const ps = await prisma.privateSession.findUnique({ where: { id: privateSessionId }, include: { session: true } });
  if (!ps || (ps.requesterId !== req.userId && ps.creatorId !== req.userId)) {
    throw new HttpError(404, 'NOT_FOUND', 'Session not found');
  }
  if (ps.status !== 'ACTIVE' && ps.status !== 'RESERVED') {
    throw new HttpError(409, 'SESSION_NOT_ACTIVE', 'Session already ended');
  }

  const endedAt = new Date();
  const intervalStart = ps.lastBilledAt ?? ps.billingStartedAt ?? ps.startedAt ?? ps.createdAt;
  const elapsedSeconds = Math.max(0, Math.floor((endedAt.getTime() - intervalStart.getTime()) / 1000));
  const elapsedMinutes = Math.floor(elapsedSeconds / 60);
  let billableCredits = ps.billedCredits;

  if (elapsedMinutes > 0) {
    const remaining = ps.reservedCredits - ps.billedCredits;
    const candidate = Math.min(elapsedMinutes * ps.rateCreditsPerMinute, remaining);
    const wallet = await prisma.wallet.findUnique({ where: { userId: ps.requesterId } });
    if (wallet && candidate > 0 && wallet.balance >= candidate) {
      const charged = await chargeBillingInterval({
        requesterId: ps.requesterId,
        creatorId: ps.creatorId,
        privateSessionId: ps.id,
        credits: candidate,
        intervalStart,
        intervalEnd: endedAt,
        secondsBilled: elapsedMinutes * 60,
        commissionPercent: await getPlatformCommissionPercent(),
      });
      billableCredits += charged.charged;
    }
  }

  await prisma.$transaction(async (tx) => {
    await tx.privateSession.update({
      where: { id: ps.id },
      data: { status: 'SETTLED', endedAt, settledAt: endedAt, billedCredits: billableCredits },
    });
    await tx.session.update({ where: { id: ps.sessionId }, data: { status: 'ENDED', endedAt } });
    await tx.sessionParticipant.updateMany({
      where: { sessionId: ps.sessionId, leftAt: null },
      data: { leftAt: endedAt },
    });
  });

  const unused = ps.reservedCredits - billableCredits;
  if (unused > 0) await releaseReservation(ps.requesterId, unused, `${ps.id}:unused`);

  getIo()?.to(`psession:${ps.id}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_ENDED, { privateSessionId: ps.id, billedCredits: billableCredits });
  res.json({ ok: true, billedCredits: billableCredits, elapsedMinutes });
});

// History of private sessions for current user
privateSessionsRouter.get('/mine', requireAuth, validateQuery(paginationSchema), async (req: Request, res: Response) => {
  const { page, pageSize } = req.query as unknown as { page: number; pageSize: number };
  const where = { OR: [{ requesterId: req.userId }, { creatorId: req.userId }] };
  const [items, total] = await Promise.all([
    prisma.privateSession.findMany({
      where,
      skip: (page - 1) * pageSize,
      take: pageSize,
      orderBy: { createdAt: 'desc' },
      include: {
        session: { include: { participants: { include: { user: { select: { id: true, profile: { select: { username: true, displayName: true } } } } } } } },
      },
    }),
    prisma.privateSession.count({ where }),
  ]);
  res.json({
    items: items.map((ps) => ({
      id: ps.id,
      status: ps.status,
      rateCreditsPerMinute: ps.rateCreditsPerMinute,
      reservedCredits: ps.reservedCredits,
      billedCredits: ps.billedCredits,
      startedAt: ps.startedAt,
      endedAt: ps.endedAt,
      partner: ps.session.participants
        .filter((p) => p.userId !== req.userId)
        .map((p) => ({ userId: p.userId, username: p.user.profile?.username, displayName: p.user.profile?.displayName }))[0],
      isRequester: ps.requesterId === req.userId,
    })),
    total, page, pageSize,
  });
});
