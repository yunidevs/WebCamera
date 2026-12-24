import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { createLiveKitToken, deleteRoom } from '../../infrastructure/livekit.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/error.js';
import { SOCKET_EVENTS } from '@promeethub/shared';
import { getIo } from '../../infrastructure/socket.js';
import { areBlocked } from '../blocks/routes.js';
import { strictLimiter } from '../../middleware/rateLimit.js';
import { getPushPublicKey, removePushSubscription, savePushSubscription, sendIncomingCallPush } from './push.js';

export const callsRouter: Router = Router();
const DIRECT_CALL_RING_TTL_MS = 60_000;

async function cancelPendingSessionAndDeleteRoom(sessionId: string, roomName: string): Promise<boolean> {
  const endedAt = new Date();
  const claimed = await prisma.$transaction(async (tx) => {
    const result = await tx.session.updateMany({
      where: { id: sessionId, status: 'PENDING' },
      data: { status: 'CANCELLED', endedAt },
    });
    if (result.count === 0) return false;
    await tx.sessionParticipant.updateMany({
      where: { sessionId, leftAt: null },
      data: { leftAt: endedAt },
    });
    return true;
  });
  if (!claimed) return false;

  try {
    await deleteRoom(roomName);
  } catch (error) {
    await prisma.$transaction(async (tx) => {
      const reopened = await tx.session.updateMany({
        where: { id: sessionId, status: 'CANCELLED', endedAt },
        data: { status: 'PENDING', endedAt: null },
      });
      if (reopened.count > 0) {
        await tx.sessionParticipant.updateMany({
          where: { sessionId, leftAt: endedAt },
          data: { leftAt: null },
        });
      }
    });
    throw error;
  }
  return true;
}

callsRouter.get('/push/config', requireAuth, (_req: Request, res: Response) => {
  res.json({ publicKey: getPushPublicKey() });
});

callsRouter.post('/push/subscriptions', requireAuth, strictLimiter, async (req: Request, res: Response) => {
  const subscription = z.object({
    endpoint: z.string().url().refine((value) => new URL(value).protocol === 'https:'),
    keys: z.object({ p256dh: z.string().min(1), auth: z.string().min(1) }),
  }).parse(req.body);
  await savePushSubscription(req.userId!, subscription);
  res.status(204).end();
});

callsRouter.delete('/push/subscriptions', requireAuth, async (req: Request, res: Response) => {
  const { endpoint } = z.object({ endpoint: z.string().url() }).parse(req.body);
  await removePushSubscription(req.userId!, endpoint);
  res.status(204).end();
});

// Direct call to a specific user profile — creates a session and rings the callee
callsRouter.post('/direct', requireAuth, strictLimiter, async (req: Request, res: Response) => {
  const { userId } = z.object({ userId: z.string().uuid() }).parse(req.body);
  if (userId === req.userId) throw new HttpError(400, 'CANNOT_CALL_SELF', 'Cannot call yourself');

  // Caller must have completed onboarding (self-declared 18+)
  const callerCheck = await prisma.user.findUnique({
    where: { id: req.userId },
    select: { onboardingCompleted: true, age: true },
  });
  if (!callerCheck?.onboardingCompleted || (callerCheck.age ?? 0) < 18) {
    throw new HttpError(403, 'ONBOARDING_REQUIRED', 'Complete onboarding before calling');
  }

  const target = await prisma.user.findUnique({
    where: { id: userId },
    include: { profile: { select: { username: true, displayName: true, avatarUrl: true } }, preferences: true },
  });
  if (!target || target.status !== 'ACTIVE' || !target.preferences?.socialEnabled
    || !target.onboardingCompleted || (target.age ?? 0) < 18) {
    throw new HttpError(404, 'USER_NOT_AVAILABLE', 'User not available for calls');
  }
  if (await areBlocked(req.userId!, userId)) {
    throw new HttpError(403, 'BLOCKED', 'Cannot call this user');
  }

  // One pending direct session per pair — reuse if it exists and is still joinable
  const existing = await prisma.session.findFirst({
    where: {
      type: 'SOCIAL',
      status: 'PENDING',
      roomName: { startsWith: 'direct_' },
      createdAt: { gte: new Date(Date.now() - DIRECT_CALL_RING_TTL_MS) },
      AND: [
        { participants: { some: { userId: req.userId! } } },
        { participants: { some: { userId } } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });

  let session;
  let created = false;
  if (existing) {
    session = existing;
  } else {
    const roomName = `direct_${req.userId!.slice(0, 8)}_${userId.slice(0, 8)}_${Date.now()}`;
    session = await prisma.session.create({
      data: {
        type: 'SOCIAL',
        roomName,
        status: 'PENDING',
        participants: { create: [{ userId: req.userId! }, { userId }] },
      },
    });
    created = true;
  }

  const caller = await prisma.user.findUnique({ where: { id: req.userId }, include: { profile: true } });
  const incomingPayload = {
    sessionId: session.id,
    roomName: session.roomName,
    expiresAt: new Date(session.createdAt.getTime() + DIRECT_CALL_RING_TTL_MS).toISOString(),
    caller: {
      id: caller?.id,
      displayName: caller?.profile?.displayName,
      username: caller?.profile?.username,
      avatarUrl: caller?.profile?.avatarUrl,
    },
  };
  if (created) {
    getIo()?.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_INCOMING, incomingPayload);
    const avatarUrl = caller?.profile?.avatarUrl;
    const avatarBase = avatarUrl?.startsWith('/uploads/') ? env.API_PUBLIC_URL : env.WEB_ORIGIN;
    const absoluteAvatarUrl = avatarUrl?.startsWith('/')
      ? new URL(avatarUrl, avatarBase).toString()
      : avatarUrl ?? null;
    void sendIncomingCallPush(userId, {
      sessionId: session.id,
      callerName: caller?.profile?.displayName ?? caller?.profile?.username ?? 'ProMeetHub',
      callerAvatarUrl: absoluteAvatarUrl,
    }).catch((error: unknown) => console.error('[calls] push dispatch failed:', error));
  }

  res.status(created ? 201 : 200).json({ sessionId: session.id, roomName: session.roomName });
});

callsRouter.get('/:sessionId/availability', requireAuth, async (req: Request, res: Response) => {
  const { sessionId } = z.object({ sessionId: z.string().uuid() }).parse(req.params);
  const participant = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: req.userId },
    select: { id: true },
  });
  if (!participant) throw new HttpError(403, 'FORBIDDEN', 'Not a participant of this session');

  const session = await prisma.session.findUnique({
    where: { id: sessionId },
    select: {
      id: true,
      type: true,
      status: true,
      createdAt: true,
      participants: {
        where: { userId: { not: req.userId } },
        select: {
          user: {
            select: {
              id: true,
              gender: true,
              profile: { select: { displayName: true, username: true, avatarUrl: true } },
            },
          },
        },
      },
    },
  });
  if (!session || session.status === 'ENDED' || session.status === 'CANCELLED'
    || (session.type === 'SOCIAL' && session.status === 'PENDING'
      && Date.now() - session.createdAt.getTime() >= DIRECT_CALL_RING_TTL_MS)) {
    res.status(410).json({ code: 'CALL_EXPIRED', message: 'Call is no longer available' });
    return;
  }

  const partner = session.participants[0]?.user;
  res.json({
    sessionId: session.id,
    status: session.status,
    type: session.type,
    partner: partner ? {
      id: partner.id,
      displayName: partner.profile?.displayName ?? null,
      username: partner.profile?.username ?? null,
      avatarUrl: partner.profile?.avatarUrl ?? null,
      gender: partner.gender,
    } : null,
  });
});

// Get LiveKit credentials + token for an authorized session
callsRouter.post('/:sessionId/token', requireAuth, async (req: Request, res: Response) => {
  const { sessionId } = z.object({ sessionId: z.string().uuid() }).parse(req.params);
  const participant = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: req.userId },
    include: { user: { select: { id: true, profile: { select: { displayName: true, username: true } } } } },
  });
  if (!participant) throw new HttpError(403, 'FORBIDDEN', 'Not a participant of this session');

  const session = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!session || session.status === 'ENDED' || session.status === 'CANCELLED'
    || (session.type === 'SOCIAL' && session.status === 'PENDING'
      && Date.now() - session.createdAt.getTime() >= DIRECT_CALL_RING_TTL_MS)) {
    throw new HttpError(409, 'SESSION_NOT_JOINABLE', 'Session is not active');
  }

  const token = await createLiveKitToken({
    roomName: session.roomName,
    userId: req.userId!,
    displayName: participant.user.profile?.displayName ?? participant.user.profile?.username,
  });

  res.json({
    token,
    url: env.LIVEKIT_URL,
    roomName: session.roomName,
    sessionId: session.id,
    type: session.type,
  });
});

// Decline an incoming call — cancels the session and notifies the caller
callsRouter.post('/:sessionId/reject', requireAuth, async (req: Request, res: Response) => {
  const { sessionId } = z.object({ sessionId: z.string().uuid() }).parse(req.params);
  const participant = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: req.userId },
  });
  if (!participant) throw new HttpError(403, 'FORBIDDEN', 'Not a participant');

  const session = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!session || session.status === 'ENDED' || session.status === 'CANCELLED') {
    return res.json({ ok: true }); // already finished — idempotent
  }
  if (session.status !== 'PENDING') {
    throw new HttpError(409, 'CALL_ALREADY_ACCEPTED', 'Call has already been accepted');
  }

  const other = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: { not: req.userId } },
    select: { userId: true },
  });

  const cancelled = await cancelPendingSessionAndDeleteRoom(sessionId, session.roomName);
  if (!cancelled) return res.json({ ok: true });

  if (other) {
    getIo()?.to(`user:${other.userId}`).emit(SOCKET_EVENTS.CALL_REJECTED, { sessionId });
    getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_REJECTED, { sessionId, by: req.userId });
  }
  getIo()?.to(`user:${req.userId}`).emit(SOCKET_EVENTS.CALL_REJECTED, { sessionId, by: req.userId });
  res.json({ ok: true });
});

// End a session (participant-initiated)
callsRouter.post('/:sessionId/end', requireAuth, async (req: Request, res: Response) => {
  const { sessionId } = z.object({ sessionId: z.string().uuid() }).parse(req.params);
  const { reason } = z.object({ reason: z.enum(['leave', 'next']).optional() }).parse(req.body ?? {});
  const participant = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: req.userId },
  });
  if (!participant) throw new HttpError(403, 'FORBIDDEN', 'Not a participant');

  const session = await prisma.session.findUnique({ where: { id: sessionId } });
  if (!session) throw new HttpError(404, 'NOT_FOUND', 'Session not found');
  if (session.status === 'ENDED' || session.status === 'CANCELLED') {
    return res.json({ ok: true });
  }

  if (session.status === 'PENDING') {
    const cancelled = await cancelPendingSessionAndDeleteRoom(sessionId, session.roomName);
    if (!cancelled) return res.json({ ok: true });
    const participants = await prisma.sessionParticipant.findMany({ where: { sessionId }, select: { userId: true } });
    for (const { userId } of participants) {
      getIo()?.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId });
    }
    getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId });
    res.json({ ok: true });
    return;
  }

  const result = await prisma.$transaction(async (tx) => {
    await tx.sessionParticipant.updateMany({
      where: { sessionId, userId: req.userId, leftAt: null },
      data: { leftAt: new Date() },
    });
    const remaining = await tx.sessionParticipant.count({ where: { sessionId, leftAt: null } });
    let finalized = false;
    if (remaining === 0) {
      const ended = await tx.session.updateMany({
        where: { id: sessionId, status: 'ACTIVE' },
        data: { status: 'ENDED', endedAt: new Date() },
      });
      finalized = ended.count > 0;
    }
    return { remaining, finalized };
  });

  if (result.remaining === 0 && !result.finalized) return res.json({ ok: true });

  // Notify peers over socket so their UI updates even without the socket handler
  if (result.remaining === 0) {
    getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId });
  } else {
    getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED, { userId: req.userId });
    if (reason === 'next') {
      // WarpMeet-style Next: partner returns to matching automatically
      getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_NEXT, { sessionId });
    }
  }
  await deleteRoom(session.roomName);
  res.json({ ok: true });
});

export async function sweepExpiredDirectCalls(): Promise<void> {
  const expired = await prisma.session.findMany({
    where: {
      type: 'SOCIAL',
      status: 'PENDING',
      createdAt: { lte: new Date(Date.now() - DIRECT_CALL_RING_TTL_MS) },
    },
    select: { id: true, roomName: true, participants: { select: { userId: true } } },
  });

  for (const session of expired) {
    const cancelled = await cancelPendingSessionAndDeleteRoom(session.id, session.roomName);
    if (!cancelled) continue;
    for (const { userId } of session.participants) {
      getIo()?.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId: session.id });
    }
    getIo()?.to(`session:${session.id}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId: session.id });
  }
}

// Session history for current user
callsRouter.get('/history', requireAuth, async (req: Request, res: Response) => {
  const participations = await prisma.sessionParticipant.findMany({
    where: { userId: req.userId },
    include: {
      session: {
        include: {
          participants: {
            include: { user: { select: { id: true, profile: { select: { username: true, displayName: true, avatarUrl: true } } } } },
          },
        },
      },
    },
    orderBy: { joinedAt: 'desc' },
    take: 50,
  });
  res.json({
    items: participations.map((p) => ({
      sessionId: p.sessionId,
      type: p.session.type,
      status: p.session.status,
      joinedAt: p.joinedAt,
      leftAt: p.leftAt,
      durationSec: p.leftAt && p.session.startedAt ? Math.round((p.leftAt.getTime() - p.session.startedAt.getTime()) / 1000) : null,
      participants: p.session.participants
        .filter((sp) => sp.userId !== req.userId)
        .map((sp) => ({
          userId: sp.userId,
          username: sp.user.profile?.username,
          displayName: sp.user.profile?.displayName,
          avatarUrl: sp.user.profile?.avatarUrl,
        })),
    })),
  });
});
