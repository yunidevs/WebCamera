import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { env } from '../config/env.js';
import { allowedOrigin } from '../config/cors.js';
import { prisma } from './prisma.js';
import { redis } from './redis.js';
import { SOCKET_EVENTS } from '@vynk/shared';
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
    const match = cookieHeader.match(/vynk_at=([^;]+)/);
    const token = match?.[1] ?? (socket.handshake.auth?.token as string | undefined);
    if (!token) return next(new Error('unauthorized'));
    const payload = jwt.verify(token, env.JWT_ACCESS_SECRET) as { sub: string };
    const user = await prisma.user.findUnique({ where: { id: payload.sub }, select: { id: true, status: true, role: true, profile: { select: { username: true, displayName: true } } } });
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

  io.use(authenticateSocket);

  io.on('connection', (socket) => {
    const user = socket.data.user as { id: string; profile?: { displayName?: string } };
    socket.join(`user:${user.id}`);

    socket.on('disconnect', () => {
      // Matching cleanup handled by matching module listeners below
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
      await redis.srem(MATCHING_QUEUE, user.id);
      await redis.del(`matchmeta:${user.id}`);
    });
  });
}

async function tryMatch(server: SocketServer) {
  // Simple FIFO matching with block exclusion. For scale, replace with Redis streams/workers.
  const members = await redis.smembers(MATCHING_QUEUE);
  if (members.length < 2) return;

  const [aId, bId] = members;
  if (!aId || !bId) return;

  const { areBlocked } = await import('../modules/blocks/routes.js');
  if (await areBlocked(aId, bId)) {
    // skip this pair — rotate: move a to end
    await redis.srem(MATCHING_QUEUE, aId);
    await redis.sadd(MATCHING_QUEUE, aId);
    return;
  }

  const [aMeta, bMeta] = await Promise.all([redis.hgetall(`matchmeta:${aId}`), redis.hgetall(`matchmeta:${bId}`)]);
  const aSocketId = aMeta?.socketId;
  const bSocketId = bMeta?.socketId;
  if (!aSocketId || !bSocketId) return;

  const [aUser, bUser] = await Promise.all([
    prisma.user.findUnique({ where: { id: aId }, include: { profile: true } }),
    prisma.user.findUnique({ where: { id: bId }, include: { profile: true } }),
  ]);
  if (!aUser || !bUser) return;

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
      country: bUser.profile?.country,
    },
  };
  server.to(aSocketId).emit(SOCKET_EVENTS.MATCHING_FOUND, payload);
  server.to(bSocketId).emit(SOCKET_EVENTS.MATCHING_FOUND, {
    ...payload,
    partner: {
      id: aUser.id,
      displayName: aUser.profile?.displayName,
      username: aUser.profile?.username,
      avatarUrl: aUser.profile?.avatarUrl,
      country: aUser.profile?.country,
    },
  });
}

// ---------- calls ----------

function registerCallHandlers(server: SocketServer) {
  server.on('connection', (socket) => {
    socket.on('call:join-room', async (payload: { sessionId: string }) => {
      const user = socket.data.user as { id: string };
      const participant = await prisma.sessionParticipant.findFirst({
        where: { sessionId: payload.sessionId, userId: user.id },
      });
      if (!participant) return socket.emit('error', { code: 'FORBIDDEN', message: 'Not a participant' });
      await socket.join(`session:${payload.sessionId}`);
      const session = await prisma.session.findUnique({ where: { id: payload.sessionId } });
      if (session && session.status === 'PENDING') {
        await prisma.session.update({ where: { id: session.id }, data: { status: 'ACTIVE', startedAt: new Date() } });
      }
      socket.to(`session:${payload.sessionId}`).emit(SOCKET_EVENTS.CALL_ACCEPTED, { userId: user.id });
    });

    socket.on('call:end', async (payload: { sessionId: string }) => {
      const user = socket.data.user as { id: string };
      const participant = await prisma.sessionParticipant.findFirst({
        where: { sessionId: payload.sessionId, userId: user.id },
      });
      if (!participant) return;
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
    });

    socket.on('disconnecting', () => {
      // leave all session rooms on disconnect
      for (const room of socket.rooms) {
        if (room.startsWith('session:')) {
          const sessionId = room.slice(8);
          void (async () => {
            const user = socket.data.user as { id: string };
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
    socket.on(SOCKET_EVENTS.CHAT_MESSAGE, async (payload: { sessionId: string; text: string }) => {
      const user = socket.data.user as { id: string; profile?: { displayName?: string } };
      const participant = await prisma.sessionParticipant.findFirst({
        where: { sessionId: payload.sessionId, userId: user.id },
      });
      if (!participant || !payload.text || payload.text.length > 1000) return;
      server.to(`session:${payload.sessionId}`).emit(SOCKET_EVENTS.CHAT_MESSAGE, {
        sessionId: payload.sessionId,
        userId: user.id,
        displayName: user.profile?.displayName,
        text: payload.text,
        at: new Date().toISOString(),
      });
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
