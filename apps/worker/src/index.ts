import 'dotenv/config';
import { PrismaClient } from '@prisma/client';
import { Redis } from 'ioredis';

const prisma = new PrismaClient();
const redis = new Redis(process.env.REDIS_URL ?? 'redis://localhost:6379', { maxRetriesPerRequest: null });

const TICK_MS = 15_000;
const MAX_SESSION_MINUTES = 120;

/**
 * Background jobs:
 * 1. Auto-end private sessions that exceed their booked duration or max cap.
 * 2. Mark stale PENDING sessions as CANCELLED.
 * 3. Expire unanswered private session requests.
 */
async function tick() {
  const now = new Date();

  // Expire unanswered requests older than 10 minutes
  await prisma.privateSessionRequest.updateMany({
    where: { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - 10 * 60 * 1000) } },
    data: { status: 'EXPIRED', respondedAt: now },
  });

  // Cancel unanswered PENDING sessions older than 5 minutes (ring timeout)
  await prisma.session.updateMany({
    where: { status: 'PENDING', createdAt: { lt: new Date(now.getTime() - 5 * 60 * 1000) } },
    data: { status: 'CANCELLED', endedAt: now },
  });

  // End ACTIVE sessions where every participant already left (missed disconnect events)
  const staleActive = await prisma.session.findMany({
    where: { status: 'ACTIVE', participants: { none: { leftAt: null } } },
    select: { id: true, roomName: true },
  });
  for (const s of staleActive) {
    await prisma.session.update({ where: { id: s.id }, data: { status: 'ENDED', endedAt: now } });
    console.log(`[worker] ended stale active session ${s.id}`);
  }

  // Auto-end private sessions past booked duration (reservedCredits / rate)
  const active = await prisma.privateSession.findMany({
    where: { status: 'ACTIVE' },
    include: { session: true },
  });
  for (const ps of active) {
    const bookedMinutes = ps.rateCreditsPerMinute > 0
      ? Math.ceil(ps.reservedCredits / ps.rateCreditsPerMinute)
      : MAX_SESSION_MINUTES;
    const cap = Math.min(bookedMinutes, MAX_SESSION_MINUTES);
    const startRef = ps.startedAt ?? ps.createdAt;
    const elapsedMin = (now.getTime() - startRef.getTime()) / 60_000;
    if (elapsedMin >= cap) {
      // Mirror API end logic: settle via shared approach — mark ended; API-side
      // settlement is authoritative, so just flag for reconciliation here.
      await prisma.privateSession.update({
        where: { id: ps.id },
        data: { status: 'DISPUTED', endedAt: now },
      });
      await prisma.session.update({ where: { id: ps.sessionId }, data: { status: 'ENDED', endedAt: now } });
      console.log(`[worker] auto-ended private session ${ps.id} after ${Math.round(elapsedMin)}min`);
    }
  }

  // Cleanup matching queue entries whose sockets are gone (best-effort)
  const members = await redis.smembers('matching:queue');
  for (const userId of members) {
    const meta = await redis.hgetall(`matchmeta:${userId}`);
    if (!meta?.socketId) {
      await redis.srem('matching:queue', userId);
    }
  }
}

console.log('[promeethub-worker] started');
setInterval(() => {
  tick().catch((err) => console.error('[worker] tick failed:', err));
}, TICK_MS);

process.on('SIGTERM', async () => {
  await prisma.$disconnect();
  redis.disconnect();
  process.exit(0);
});
