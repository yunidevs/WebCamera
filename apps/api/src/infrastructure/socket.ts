import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { env } from '../config/env.js';
import { allowedOrigin } from '../config/cors.js';
import { prisma } from './prisma.js';
import { redis } from './redis.js';
import { SOCKET_EVENTS } from '@promeethub/shared';
import { areBlocked } from '../modules/blocks/routes.js';
import { markOnline, markOffline, refreshOnline, expireExistingPresence, setInCall } from './presence.js';
import { deleteRoom } from './livekit.js';
import jwt from 'jsonwebtoken';
import { getAccessCookie } from '../middleware/auth.js';
import type { Socket } from 'socket.io';

let io: SocketServer | null = null;

export function getIo(): SocketServer | null {
  return io;
}

async function authenticateSocket(socket: Socket, next: (err?: Error) => void) {
  try {
    const cookieHeader = socket.handshake.headers.cookie ?? '';
    const match = cookieHeader.match(/promeethub_at=([^;]+)/);
    const token = match?.[1] ?? (socket.handshake.auth?.token as string | undefined);
    if (!token) return next(new Error('unauthorized'));
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub: string };
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, status: true, role: true, gender: true, profile: { select: { username: true, displayName: true, avatarUrl: true } } } });
    if (!user || user.status !== 'ACTIVE') return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  } catch {
    next(new Error('unauthorized'));
  }
}

export function initSocket(httpServer: HttpServer): SocketServer {
  io = new SocketServer(httpServer, {
    cors: { origin: allowedOrigin, credentials: true },
  });

  void expireExistingPresence().catch((error) => {
    console.error('[presence] failed to expire existing socket entries:', error);
  });

  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: string; gender?: string | null; profile?: { displayName?: string; avatarUrl?: string | null } };
    socket.join(`user:${user.id}`);
    void markOnline(user.id, socket.id).then(() => {
      io?.emit(SOCKET_EVENTS.PRESENCE_CHANGED, { userId: user.id, online: true });
    }).catch((error) => {
      console.error('[presence] failed to mark socket online:', error);
    });

    socket.conn.on('packet', (packet) => {
      if (packet.type === 'pong') {
        void refreshOnline(user.id, socket.id).catch((error) => {
          console.error('[presence] failed to refresh socket lease:', error);
        });
      }
    });

    socket.on('disconnect', () => {
      // Remove from matching queue so we never pair a ghost
      void (async () => {
        const online = await markOffline(user.id, socket.id);
        io?.emit(SOCKET_EVENTS.PRESENCE_CHANGED, { userId: user.id, online });
        await setInCall(user.id, false);
        await redis.srem('matching:queue', user.id);
        await redis.del(`matchmeta:${user.id}`);
      })().catch((error) => {
        console.error('[socket] disconnect cleanup failed:', error);
      });
    });
  });

  // Delegate domain events to module handlers registered elsewhere
  registerMatchingHandlers(io);
  registerCallHandlers(io);
  registerChatHandlers(io);
  registerPrivateSessionHandlers(io);

  return io;
}

// ---------- matching ----------

const MATCHING_QUEUE = 'matching:queue';

export function registerMatchingHandlers(server: SocketServer) {
  server.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.MATCHING_JOIN, async (payload: { environment?: string; languages?: string[] }) => {
      const user = socket.data.user as { id: string };
      const env_ = payload?.environment ?? 'SOCIAL';
      if (env_ !== 'SOCIAL') {
        socket.emit(SOCKET_EVENTS.MATCHING_TIMEOUT, { reason: 'PRIVATE_MATCHING_DISABLED' });
        return;
      }
      // Only onboarded adults (self-declared 18+) can enter the matching queue
      const me = await prisma.user.findUnique({
        where: { id: user.id },
        select: { onboardingCompleted: true, age: true },
      });
      if (!me?.onboardingCompleted || (me.age ?? 0) < 18) {
        socket.emit(SOCKET_EVENTS.MATCHING_TIMEOUT, { reason: 'ONBOARDING_REQUIRED' });
        return;
      }
      // Enqueue with metadata
      await redis.hset(`matchmeta:${user.id}`, {
        languages: JSON.stringify(payload?.languages ?? []),
        socketId: socket.id,
      });
      await redis.sadd(MATCHING_QUEUE, user.id);
      socket.emit(SOCKET_EVENTS.MATCHING_SEARCHING, { status: 'searching' });
      void tryMatch(server);
    });

    socket.on(SOCKET_EVENTS.MATCHING_LEAVE, async () => {
      const user = socket.data.user as { id: string };
      // Only remove from the queue — do NOT delete matchmeta. A JOIN/LEAVE
      // race (StrictMode remount) can reorder sadd/srem; keeping the meta is
      // safe because tryMatch validates socket liveness and only reads meta
      // for queue members.
      await redis.srem(MATCHING_QUEUE, user.id);
    });
  });
}

async function tryMatch(server: SocketServer) {
  // Serialize match attempts — concurrent joins must not create duplicate sessions
  const locked = await redis.set('matching:lock', '1', 'PX', 2000, 'NX');
  if (!locked) return;
  try {
    await tryMatchInner(server);
  } finally {
    await redis.del('matching:lock');
  }
}

interface MatchCandidate {
  id: string;
  gender: string | null;
  interestedIn: string[];
  age: number | null;
  onboardingCompleted: boolean;
  profile: { displayName?: string | null; username?: string | null; avatarUrl?: string | null; country?: string | null } | null;
}

function isAdultOnboarded(u: MatchCandidate): boolean {
  return u.onboardingCompleted && (u.age ?? 0) >= 18;
}

// Mutual compatibility: each side's gender must be in the other's interestedIn
function isCompatible(a: MatchCandidate, b: MatchCandidate): boolean {
  if (!a.gender || !b.gender) return false;
  return a.interestedIn.includes(b.gender) && b.interestedIn.includes(a.gender);
}

async function tryMatchInner(server: SocketServer) {
  // Simple FIFO matching with block + preference exclusion. For scale, replace with Redis streams/workers.
  // Loop so stale queue entries (dead sockets) are evicted and real pairs still match.
  for (let attempt = 0; attempt < 10; attempt++) {
    const members = await redis.smembers(MATCHING_QUEUE);
    if (members.length < 2) return;

    // Load metadata + socket liveness for every member
    const infos = await Promise.all(
      members.map(async (id) => {
        const meta = await redis.hgetall(`matchmeta:${id}`);
        const alive = !!meta?.socketId && server.sockets.sockets.has(meta.socketId);
        return { id, alive };
      }),
    );

    // Evict ghosts: queue entries whose socket is no longer connected
    for (const info of infos) {
      if (!info.alive) {
        await redis.srem(MATCHING_QUEUE, info.id);
        await redis.del(`matchmeta:${info.id}`);
      }
    }
    const aliveIds = infos.filter((i) => i.alive).map((i) => i.id);
    if (aliveIds.length < 2) continue;

    const users = await prisma.user.findMany({
      where: { id: { in: aliveIds } },
      include: { profile: true },
    });
    const byId = new Map(users.map((u) => [u.id, u as MatchCandidate]));

    // Drop users that vanished or are not eligible (not onboarded / under 18)
    const eligible = aliveIds.filter((id) => {
      const u = byId.get(id);
      if (!u || !isAdultOnboarded(u)) {
        void redis.srem(MATCHING_QUEUE, id);
        void redis.del(`matchmeta:${id}`);
        return false;
      }
      return true;
    });
    if (eligible.length < 2) continue;

    // Random pairing among eligible searchers: mutually compatible pairs are
    // preferred, but any unblocked pair matches as fallback — searching users
    // must always connect when someone else is searching.
    const shuffled = [...eligible].sort(() => Math.random() - 0.5);
    let fallback: { aId: string; bId: string; a: MatchCandidate; b: MatchCandidate } | null = null;
    for (let i = 0; i < shuffled.length; i++) {
      for (let j = i + 1; j < shuffled.length; j++) {
        const aId = shuffled[i]!;
        const bId = shuffled[j]!;
        if (await areBlocked(aId, bId)) continue;
        const a = byId.get(aId)!;
        const b = byId.get(bId)!;
        if (isCompatible(a, b)) {
          await createMatch(server, aId, bId, a, b);
          return;
        }
        fallback ??= { aId, bId, a, b };
      }
    }
    if (fallback) {
      await createMatch(server, fallback.aId, fallback.bId, fallback.a, fallback.b);
    }
    return;
  }
}

async function createMatch(
  server: SocketServer,
  aId: string,
  bId: string,
  aUser: { id: string; gender: string | null; profile: { displayName?: string | null; username?: string | null; avatarUrl?: string | null; country?: string | null } | null },
  bUser: { id: string; gender: string | null; profile: { displayName?: string | null; username?: string | null; avatarUrl?: string | null; country?: string | null } | null },
) {

  const roomName = `social_${aId.slice(0, 8)}_${bId.slice(0, 8)}_${Date.now()}`;
  const session = await prisma.session.create({
    data: {
      type: 'SOCIAL',
      roomName,
      status: 'PENDING',
      participants: { create: [{ userId: aId }, { userId: bId }] },
    },
  });

  await redis.srem(MATCHING_QUEUE, aId);
  await redis.srem(MATCHING_QUEUE, bId);
  await redis.del(`matchmeta:${aId}`, `matchmeta:${bId}`);

  const payload = {
    sessionId: session.id,
    roomName,
    partner: {
      id: bUser.id,
      displayName: bUser.profile?.displayName,
      username: bUser.profile?.username,
      avatarUrl: bUser.profile?.avatarUrl,
      gender: bUser.gender,
      country: bUser.profile?.country,
    },
  };
  server.to(`user:${aId}`).emit(SOCKET_EVENTS.MATCHING_FOUND, payload);
  server.to(`user:${bId}`).emit(SOCKET_EVENTS.MATCHING_FOUND, {
    ...payload,
    partner: {
      id: aUser.id,
      displayName: aUser.profile?.displayName,
      username: aUser.profile?.username,
      avatarUrl: aUser.profile?.avatarUrl,
      gender: aUser.gender,
      country: aUser.profile?.country,
    },
  });
}

// ---------- calls ----------

function registerCallHandlers(server: SocketServer) {
  server.on('connection', (socket) => {
    socket.on('call:join-room', async (payload: { sessionId: string }) => {
      try {
        const user = socket.data.user as { id: string };
        if (typeof payload?.sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.sessionId)) {
          return socket.emit('error', { code: 'BAD_REQUEST', message: 'Invalid sessionId' });
        }
        const participant = await prisma.sessionParticipant.findFirst({
          where: { sessionId: payload.sessionId, userId: user.id },
        });
        if (!participant) return socket.emit('error', { code: 'FORBIDDEN', message: 'Not a participant' });
        // Joining a call removes the user from the matching queue — prevents
        // re-matching while already in a session (e.g. StrictMode re-join)
        await redis.srem('matching:queue', user.id);
        await redis.del(`matchmeta:${user.id}`);
        void setInCall(user.id, true);
        const roomName = `session:${payload.sessionId}`;
        const peers = await server.in(roomName).fetchSockets();
        await socket.join(roomName);
        const session = await prisma.session.findUnique({ where: { id: payload.sessionId } });
        const accepted = session?.status === 'PENDING'
          && (session.type !== 'SOCIAL' || peers.some((peer) => (peer.data.user as { id?: string } | undefined)?.id !== user.id));
        if (session && accepted) {
          await prisma.session.update({ where: { id: session.id }, data: { status: 'ACTIVE', startedAt: new Date() } });
          for (const { userId } of await prisma.sessionParticipant.findMany({
            where: { sessionId: session.id },
            select: { userId: true },
          })) {
            server.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_ACCEPTED, { sessionId: session.id, userId: user.id });
          }
        }
        // Rejoin allowed: clear previous leftAt so refresh/reconnect works
        await prisma.sessionParticipant.updateMany({
          where: { sessionId: payload.sessionId, userId: user.id, leftAt: { not: null } },
          data: { leftAt: null },
        });
      } catch (err) {
        console.error('[socket] call:join-room failed:', err);
      }
    });

    socket.on('call:end', async (payload: { sessionId: string }) => {
      try {
      const user = socket.data.user as { id: string };
      void setInCall(user.id, false);
      if (typeof payload?.sessionId !== 'string' || !/^[0-9a-f-]{36}$/i.test(payload.sessionId)) return;
      const participant = await prisma.sessionParticipant.findFirst({
        where: { sessionId: payload.sessionId, userId: user.id },
      });
      if (!participant) return;
      const session = await prisma.session.findUnique({ where: { id: payload.sessionId } });
      if (!session || session.status === 'ENDED' || session.status === 'CANCELLED') return;
      if (session?.status === 'PENDING') {
        await prisma.session.updateMany({
          where: { id: session.id, status: 'PENDING' },
          data: { status: 'CANCELLED', endedAt: new Date() },
        });
        await prisma.sessionParticipant.updateMany({
          where: { sessionId: session.id, leftAt: null },
          data: { leftAt: new Date() },
        });
        const participants = await prisma.sessionParticipant.findMany({
          where: { sessionId: session.id },
          select: { userId: true },
        });
        for (const { userId } of participants) {
          server.to(`user:${userId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId: session.id });
        }
        server.to(`session:${session.id}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId: session.id });
        await deleteRoom(session.roomName);
        return;
      }
      await prisma.sessionParticipant.update({
        where: { id: participant.id },
        data: { leftAt: new Date() },
      });
      const remaining = await prisma.sessionParticipant.count({
        where: { sessionId: payload.sessionId, leftAt: null },
      });
      if (remaining === 0) {
        await prisma.session.update({
          where: { id: payload.sessionId },
          data: { status: 'ENDED', endedAt: new Date() },
        });
        server.to(`session:${payload.sessionId}`).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId: payload.sessionId });
      } else {
        socket.to(`session:${payload.sessionId}`).emit(SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED, { userId: user.id });
      }
      } catch (err) {
        console.error('[socket] call:end failed:', err);
      }
    });

    socket.on('disconnecting', () => {
      // leave all session rooms on disconnect
      for (const room of socket.rooms) {
        if (room.startsWith('session:')) {
          const sessionId = room.slice(8);
          void (async () => {
            const user = socket.data.user as { id: string };
            const session = await prisma.session.findUnique({
              where: { id: sessionId },
              select: { status: true },
            });
            if (!session || session.status === 'ENDED' || session.status === 'CANCELLED') return;
            await prisma.sessionParticipant.updateMany({
              where: { sessionId, userId: user.id, leftAt: null },
              data: { leftAt: new Date() },
            });
            const remaining = await prisma.sessionParticipant.count({
              where: { sessionId, leftAt: null },
            });
            if (remaining === 0) {
              await prisma.session.update({ where: { id: sessionId }, data: { status: 'ENDED', endedAt: new Date() } });
              server.to(room).emit(SOCKET_EVENTS.CALL_ENDED, { sessionId });
            } else {
              server.to(room).emit(SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED, { userId: user.id });
            }
          })();
        }
      }
    });
  });
}

// ---------- chat ----------

function registerChatHandlers(server: SocketServer) {
  server.on('connection', (socket) => {
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, async (payload: {
      sessionId?: string;
      privateSessionId?: string;
      text?: string;
      imageUrl?: string;
    }) => {
      try {
        const user = socket.data.user as { id: string; gender?: string | null; profile?: { displayName?: string; avatarUrl?: string | null } };
        const text = typeof payload?.text === 'string' ? payload.text.slice(0, 1000) : '';
        // Only server-issued upload paths are allowed — never trust arbitrary URLs
        const imageUrl = typeof payload?.imageUrl === 'string' && payload.imageUrl.startsWith('/uploads/chat/')
          ? payload.imageUrl
          : null;
        if (!text && !imageUrl) return;

        let room: string | null = null;
        if (typeof payload?.sessionId === 'string' && payload.sessionId) {
          const participant = await prisma.sessionParticipant.findFirst({
            where: { sessionId: payload.sessionId, userId: user.id },
          });
          if (participant) room = `session:${payload.sessionId}`;
        } else if (typeof payload?.privateSessionId === 'string' && payload.privateSessionId) {
          const ps = await prisma.privateSession.findUnique({ where: { id: payload.privateSessionId } });
          if (ps && (ps.requesterId === user.id || ps.creatorId === user.id)) room = `psession:${payload.privateSessionId}`;
        }
        if (!room) return;

        server.to(room).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
          sessionId: payload.sessionId ?? null,
          privateSessionId: payload.privateSessionId ?? null,
          userId: user.id,
          displayName: user.profile?.displayName,
          avatarUrl: user.profile?.avatarUrl,
          gender: user.gender,
          text,
          imageUrl,
          at: new Date().toISOString(),
        });
      } catch (err) {
        console.error('[chat] handler error:', err);
      }
    });
  });
}

// ---------- private sessions ----------

function registerPrivateSessionHandlers(server: SocketServer) {
  server.on('connection', (socket) => {
    socket.on('private-session:join', async (payload: { privateSessionId: string }) => {
      const user = socket.data.user as { id: string };
      const ps = await prisma.privateSession.findUnique({ where: { id: payload.privateSessionId } });
      if (!ps || (ps.requesterId !== user.id && ps.creatorId !== user.id)) return;
      await socket.join(`psession:${ps.id}`);
    });
    socket.on('private-session:end', async (payload: { privateSessionId: string }) => {
      const user = socket.data.user as { id: string };
      const ps = await prisma.privateSession.findUnique({ where: { id: payload.privateSessionId } });
      if (!ps || (ps.requesterId !== user.id && ps.creatorId !== user.id)) return;
      // settlement handled by worker/billing module
      server.to(`psession:${ps.id}`).emit(SOCKET_EVENTS.PRIVATE_SESSION_ENDED, { privateSessionId: ps.id });
    });
  });
}
