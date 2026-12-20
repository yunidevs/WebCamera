import { Router } from 'express';
import type { Request, Response } from 'express';
import { z } from 'zod';
import { randomBytes } from 'node:crypto';
import { requireAuth } from '../../middleware/auth.js';
import { prisma } from '../../infrastructure/prisma.js';
import { deleteRoom } from '../../infrastructure/livekit.js';
import { redis } from '../../infrastructure/redis.js';
import { getIo } from '../../infrastructure/socket.js';
import { HttpError } from '../../middleware/error.js';
import { strictLimiter } from '../../middleware/rateLimit.js';

export const roomsRouter: Router = Router();
const MAX_PARTICIPANTS = 8;
const ROOM_PRESENCE_GRACE_MS = 2 * 60 * 1000;
const ROOM_PRESENCE_TTL_SECONDS = 90;
const inviteCode = () => randomBytes(4).toString('hex').toUpperCase(); // 8 chars
const roomPresenceKey = (roomId: string, userId: string) => `group-room:presence:${roomId}:${userId}`;

const participantInclude = { include: { user: { select: { id: true, profile: { select: { username: true, displayName: true, avatarUrl: true } } } } } } as const;

async function getPresentParticipantIds(roomId: string, userIds: string[]): Promise<Set<string>> {
  if (!userIds.length) return new Set();
  const values = await redis.mget(...userIds.map((userId) => roomPresenceKey(roomId, userId)));
  return new Set(userIds.filter((_, index) => values[index] === '1'));
}

async function clearRoomPresence(roomId: string, userIds: string[]) {
  if (userIds.length) await redis.del(...userIds.map((userId) => roomPresenceKey(roomId, userId)));
}

async function deleteEndedGroupRoom(sessionId: string, roomName: string, endedAt: Date) {
  try {
    await deleteRoom(roomName);
  } catch (error) {
    await prisma.$transaction(async (tx) => {
      const reopened = await tx.session.updateMany({
        where: { id: sessionId, type: 'GROUP', status: 'ENDED', endedAt },
        data: { status: 'ACTIVE', endedAt: null },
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
}

let roomSweepInFlight: Promise<void> | null = null;

async function sweepInactiveGroupRoomsOnce() {
  const rooms = await prisma.session.findMany({
    where: { type: 'GROUP', status: 'ACTIVE' },
    select: {
      id: true,
      roomName: true,
      createdAt: true,
      participants: { select: { userId: true, joinedAt: true, leftAt: true } },
    },
  });
  const presenceByRoom = new Map(await Promise.all(rooms.map(async (room) => {
    const activeIds = room.participants.filter((participant) => !participant.leftAt).map((participant) => participant.userId);
    return [room.id, await getPresentParticipantIds(room.id, activeIds)] as const;
  })));
  const now = Date.now();

  for (const room of rooms) {
    const presentIds = presenceByRoom.get(room.id) ?? new Set<string>();
    const lastJoinedAt = room.participants
      .filter((participant) => !participant.leftAt)
      .reduce((latest, participant) => Math.max(latest, participant.joinedAt.getTime()), room.createdAt.getTime());
    if (presentIds.size > 0 || now - lastJoinedAt < ROOM_PRESENCE_GRACE_MS) continue;

    const endedAt = new Date();
    const claimed = await prisma.$transaction(async (tx) => {
      const result = await tx.session.updateMany({
        where: { id: room.id, type: 'GROUP', status: 'ACTIVE' },
        data: { status: 'ENDED', endedAt },
      });
      if (result.count === 0) return false;
      await tx.sessionParticipant.updateMany({
        where: { sessionId: room.id, leftAt: null },
        data: { leftAt: endedAt },
      });
      return true;
    });
    if (!claimed) continue;
    await clearRoomPresence(room.id, room.participants.map((participant) => participant.userId));
    await deleteEndedGroupRoom(room.id, room.roomName, endedAt);
  }
}

export function sweepInactiveGroupRooms(): Promise<void> {
  if (roomSweepInFlight) return roomSweepInFlight;
  roomSweepInFlight = sweepInactiveGroupRoomsOnce().finally(() => { roomSweepInFlight = null; });
  return roomSweepInFlight;
}

function roomJson(s: { id: string; name: string | null; inviteCode: string | null; creatorId: string | null; maxParticipants: number; status: string; createdAt: Date; participants: { userId: string; joinedAt: Date; leftAt: Date | null; user: { id: string; profile: { username: string | null; displayName: string | null; avatarUrl: string | null } | null } }[] }, meId: string, presentIds?: Set<string>) {
  const active = s.participants.filter((p) => !p.leftAt);
  const visibleParticipants = presentIds ? active.filter((p) => presentIds.has(p.userId)) : active;
  const canShareInvite = s.creatorId === meId || active.some((p) => p.userId === meId);
  return {
    id: s.id,
    name: s.name,
    inviteCode: canShareInvite ? s.inviteCode : null,
    inviteUrl: canShareInvite && s.inviteCode ? `/rooms/join/${s.inviteCode}` : null,
    creatorId: s.creatorId,
    isCreator: s.creatorId === meId,
    isMember: active.some((p) => p.userId === meId),
    maxParticipants: s.maxParticipants,
    status: s.status,
    createdAt: s.createdAt,
    participants: visibleParticipants.map((p) => ({
      userId: p.userId,
      username: p.user.profile?.username,
      displayName: p.user.profile?.displayName,
      avatarUrl: p.user.profile?.avatarUrl,
      isSelf: p.userId === meId,
      joinedAt: p.joinedAt,
    })),
    participantCount: visibleParticipants.length,
  };
}

// Create a group room — creator joins automatically
roomsRouter.post('/', requireAuth, strictLimiter, async (req: Request, res: Response) => {
  const { name } = z.object({ name: z.string().max(60).optional() }).parse(req.body ?? {});
  const me = await prisma.user.findUnique({ where: { id: req.userId! }, select: { onboardingCompleted: true, age: true, profile: { select: { displayName: true } } } });
  if (!me?.onboardingCompleted || (me.age ?? 0) < 18) {
    throw new HttpError(403, 'ONBOARDING_REQUIRED', 'Complete onboarding before creating rooms');
  }
  const code = inviteCode();
  const roomName = `group_${code.toLowerCase()}`;
  const session = await prisma.session.create({
    data: {
      type: 'GROUP',
      roomName,
      name: name?.trim() || null,
      inviteCode: code,
      creatorId: req.userId!,
      maxParticipants: MAX_PARTICIPANTS,
      status: 'ACTIVE',
      startedAt: new Date(),
      participants: { create: [{ userId: req.userId! }] },
    },
    include: { participants: participantInclude },
  });
  res.status(201).json({ room: roomJson(session, req.userId!) });
});

// List rooms with a recent heartbeat from a connected group-call client.
roomsRouter.get('/', requireAuth, async (req: Request, res: Response) => {
  await sweepInactiveGroupRooms();
  const rooms = await prisma.session.findMany({
    where: { type: 'GROUP', status: 'ACTIVE' },
    include: { participants: participantInclude },
    orderBy: { createdAt: 'desc' },
  });
  const presenceByRoom = new Map(await Promise.all(rooms.map(async (room) => {
    const activeIds = room.participants.filter((participant) => !participant.leftAt).map((participant) => participant.userId);
    return [room.id, await getPresentParticipantIds(room.id, activeIds)] as const;
  })));
  const live: typeof rooms = [];

  for (const room of rooms) {
    const participantIds = presenceByRoom.get(room.id) ?? new Set<string>();
    const currentParticipants = room.participants.filter((participant) =>
      !participant.leftAt && participantIds.has(participant.userId),
    );
    if (currentParticipants.length) {
      live.push({
        ...room,
        participants: currentParticipants.map((participant) => ({ ...participant, leftAt: null })),
      });
    }
  }

  res.json({
    items: live.map((room) => ({
      ...roomJson(room, req.userId!),
      inviteCode: null,
      inviteUrl: null,
    })),
  });
});

// Join by invite code (also accepts the raw code or full path fragment)
roomsRouter.post('/join', requireAuth, strictLimiter, async (req: Request, res: Response) => {
  const { code, roomId } = z.object({ code: z.string().min(4).max(20), roomId: z.string().uuid().optional() }).parse(req.body);
  const normalized = code.trim().toUpperCase().replace(/^\/ROOMS\/JOIN\//, '');
  const session = await prisma.session.findUnique({
    where: { inviteCode: normalized },
    include: { participants: participantInclude },
  });
  if (!session || session.type !== 'GROUP' || session.status !== 'ACTIVE') {
    throw new HttpError(404, 'ROOM_NOT_FOUND', 'Room not found or already ended');
  }
  if (roomId && session.id !== roomId) {
    throw new HttpError(400, 'INVALID_ROOM_CODE', 'Invite code does not match this room');
  }
  const active = session.participants.filter((p) => !p.leftAt);
  const presentIds = await getPresentParticipantIds(session.id, active.map((p) => p.userId));
  const existing = active.find((p) => p.userId === req.userId);
  if (existing && presentIds.has(req.userId!)) {
    return res.json({ room: roomJson(session, req.userId!, presentIds) }); // idempotent rejoin
  }
  if (presentIds.size >= session.maxParticipants) {
    throw new HttpError(409, 'ROOM_FULL', `Room is full (${session.maxParticipants} max participants)`);
  }
  // Rejoin after leaving: revive the existing participant row instead of
  // creating a duplicate (sessionId+userId is unique).
  const prior = session.participants.find((p) => p.userId === req.userId);
  const updated = prior
    ? await prisma.session.update({
        where: { id: session.id },
        data: { participants: { update: { where: { id: prior.id }, data: { leftAt: null, joinedAt: new Date() } } } },
        include: { participants: participantInclude },
      })
    : await prisma.session.update({
        where: { id: session.id },
        data: { participants: { create: [{ userId: req.userId! }] } },
        include: { participants: participantInclude },
      });
  getIo()?.to(`session:${session.id}`).emit('room:participant-joined', { userId: req.userId });
  const updatedPresentIds = await getPresentParticipantIds(
    session.id,
    updated.participants.filter((participant) => !participant.leftAt).map((participant) => participant.userId),
  );
  res.status(201).json({ room: roomJson(updated, req.userId!, updatedPresentIds) });
});

roomsRouter.post('/:id/presence', requireAuth, async (req: Request, res: Response) => {
  const id = z.string().uuid().parse(req.params.id);
  const participant = await prisma.sessionParticipant.findFirst({
    where: { sessionId: id, userId: req.userId, leftAt: null, session: { type: 'GROUP', status: 'ACTIVE' } },
    select: { id: true },
  });
  if (!participant) throw new HttpError(403, 'FORBIDDEN', 'Not an active room participant');
  await redis.set(roomPresenceKey(id, req.userId!), '1', 'EX', ROOM_PRESENCE_TTL_SECONDS);
  res.json({ ok: true });
});

roomsRouter.get('/:id', requireAuth, async (req: Request, res: Response) => {
  const id = z.string().uuid().parse(req.params.id);
  const session = await prisma.session.findUnique({
    where: { id },
    include: { participants: participantInclude },
  });
  if (!session || session.type !== 'GROUP') throw new HttpError(404, 'NOT_FOUND', 'Room not found');
  const isMember = session.participants.some((p) => p.userId === req.userId && !p.leftAt);
  const isCreator = session.creatorId === req.userId;
  const activeIds = session.participants.filter((participant) => !participant.leftAt).map((participant) => participant.userId);
  const presentIds = await getPresentParticipantIds(session.id, activeIds);
  if (!isMember && !isCreator && session.status === 'ACTIVE') {
    // Non-members can preview name/count but not participant details
    return res.json({ room: { id: session.id, name: session.name, status: session.status, participantCount: presentIds.size, canJoin: presentIds.size < session.maxParticipants } });
  }
  res.json({ room: roomJson(session, req.userId!, presentIds) });
});

// Leave (or kick if creator)
roomsRouter.post('/:id/leave', requireAuth, async (req: Request, res: Response) => {
  const id = z.string().uuid().parse(req.params.id);
  const { kickUserId } = z.object({ kickUserId: z.string().uuid().optional() }).parse(req.body ?? {});
  const session = await prisma.session.findUnique({ where: { id }, include: { participants: { include: { user: { select: { id: true } } } } } });
  if (!session || session.type !== 'GROUP') throw new HttpError(404, 'NOT_FOUND', 'Room not found');
  const targetId = kickUserId ?? req.userId!;
  const isCreator = session.creatorId === req.userId;
  if (kickUserId && !isCreator) throw new HttpError(403, 'FORBIDDEN', 'Only the creator can kick');
  if (!kickUserId && !session.participants.some((p) => p.userId === req.userId && !p.leftAt) && !isCreator) {
    throw new HttpError(403, 'FORBIDDEN', 'Not a participant');
  }
  await prisma.sessionParticipant.updateMany({
    where: { sessionId: id, userId: targetId, leftAt: null },
    data: { leftAt: new Date() },
  });
  await redis.del(roomPresenceKey(id, targetId));
  getIo()?.to(`session:${id}`).emit('room:participant-left', { userId: targetId, kicked: !!kickUserId });
  const remainingRows = await prisma.sessionParticipant.findMany({
    where: { sessionId: id, leftAt: null },
    select: { userId: true },
  });
  const remainingIds = await getPresentParticipantIds(id, remainingRows.map((participant) => participant.userId));
  if (remainingIds.size === 0) {
    const endedAt = new Date();
    await prisma.sessionParticipant.updateMany({
      where: { sessionId: id, leftAt: null },
      data: { leftAt: endedAt },
    });
    const ended = await prisma.session.updateMany({
      where: { id, type: 'GROUP', status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt },
    });
    if (ended.count === 0) {
      return res.json({ ok: true });
    }
    await clearRoomPresence(id, session.participants.map((participant) => participant.userId));
    await deleteEndedGroupRoom(id, session.roomName, endedAt);
    getIo()?.to(`session:${id}`).emit('room:ended', { sessionId: id });
  } else if (isCreator && !kickUserId && session.creatorId === req.userId) {
    // Creator left voluntarily: transfer ownership to earliest remaining participant
    const next = await prisma.sessionParticipant.findFirst({
      where: { sessionId: id, userId: { in: [...remainingIds] }, leftAt: null },
      orderBy: { joinedAt: 'asc' },
      select: { userId: true },
    });
    if (next) {
      await prisma.session.update({ where: { id }, data: { creatorId: next.userId } });
      getIo()?.to(`session:${id}`).emit('room:creator-changed', { creatorId: next.userId });
    }
  }
  res.json({ ok: true });
});

// End room — creator only
roomsRouter.post('/:id/end', requireAuth, async (req: Request, res: Response) => {
  const id = z.string().uuid().parse(req.params.id);
  const session = await prisma.session.findUnique({ where: { id } });
  if (!session || session.type !== 'GROUP') throw new HttpError(404, 'NOT_FOUND', 'Room not found');
  if (session.creatorId !== req.userId) throw new HttpError(403, 'FORBIDDEN', 'Only the creator can end the room');
  const endedAt = new Date();
  const ended = await prisma.$transaction(async (tx) => {
    const result = await tx.session.updateMany({
      where: { id, type: 'GROUP', status: 'ACTIVE' },
      data: { status: 'ENDED', endedAt },
    });
    if (result.count === 0) return false;
    await tx.sessionParticipant.updateMany({ where: { sessionId: id, leftAt: null }, data: { leftAt: endedAt } });
    return true;
  });
  if (!ended) return res.json({ ok: true });
  const participants = await prisma.sessionParticipant.findMany({ where: { sessionId: id }, select: { userId: true } });
  await clearRoomPresence(id, participants.map((participant) => participant.userId));
  await deleteEndedGroupRoom(id, session.roomName, endedAt);
  getIo()?.to(`session:${id}`).emit('room:ended', { sessionId: id });
  res.json({ ok: true });
});
