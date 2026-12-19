import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { createLiveKitToken, deleteRoom } from '../../infrastructure/livekit.js';
import { env } from '../../config/env.js';
import { HttpError } from '../../middleware/error.js';
import { SOCKET_EVENTS } from '@vynk/shared';
import { getIo } from '../../infrastructure/socket.js';
import { areBlocked } from '../blocks/routes.js';
import { strictLimiter } from '../../middleware/rateLimit.js';

export const callsRouter: Router = Router();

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
      createdAt: { gte: new Date(Date.now() - 5 * 60 * 1000) },
      AND: [
        { participants: { some: { userId: req.userId! } } },
        { participants: { some: { userId } } },
      ],
    },
    orderBy: { createdAt: 'desc' },
  });

  let session;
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
  }

  const caller = await prisma.user.findUnique({ where: { id: req.userId }, include: { profile: true } });
  getIo()?.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_INCOMING, {
    sessionId: session.id,
    roomName: session.roomName,
    caller: {
      id: caller?.id,
      displayName: caller?.profile?.displayName,
      username: caller?.profile?.username,
      avatarUrl: caller?.profile?.avatarUrl,
    },
  });

  res.status(201).json({ sessionId: session.id, roomName: session.roomName });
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
  if (!session || session.status === 'ENDED' || session.status === 'CANCELLED') {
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

  const other = await prisma.sessionParticipant.findFirst({
    where: { sessionId, userId: { not: req.userId } },
    select: { userId: true },
  });

  await prisma.$transaction(async (tx) => {
    await tx.sessionParticipant.updateMany({
      where: { sessionId, leftAt: null },
      data: { leftAt: new Date() },
    });
    await tx.session.update({ where: { id: sessionId }, data: { status: 'CANCELLED', endedAt: new Date() } });
  });
  await deleteRoom(session.roomName);

  if (other) {
    getIo()?.to(`user:${other.userId}`).emit(SOCKET_EVENTS.CALL_REJECTED, { sessionId });
    getIo()?.to(`session:${sessionId}`).emit(SOCKET_EVENTS.CALL_REJECTED, { sessionId, by: req.userId });
  }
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

  const result = await prisma.$transaction(async (tx) => {
    await tx.sessionParticipant.updateMany({
      where: { sessionId, userId: req.userId, leftAt: null },
      data: { leftAt: new Date() },
    });
    const remaining = await tx.sessionParticipant.count({ where: { sessionId, leftAt: null } });
    if (remaining === 0) {
      await tx.session.update({ where: { id: sessionId }, data: { status: 'ENDED', endedAt: new Date() } });
    }
    return { remaining };
  });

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
