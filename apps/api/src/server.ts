import 'express-async-errors';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import helmet from 'helmet';
import cors from 'cors';
import compression from 'compression';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { allowedOrigin } from './config/cors.js';
import { prisma } from './infrastructure/prisma.js';
import { redis, redisHealth } from './infrastructure/redis.js';
import { initSocket } from './infrastructure/socket.js';
import { apiLimiter } from './middleware/rateLimit.js';
import { errorHandler, notFound } from './middleware/error.js';

import { authRouter } from './modules/auth/routes.js';
import { profilesRouter } from './modules/profiles/routes.js';
import { blocksRouter } from './modules/blocks/routes.js';
import { reportsRouter } from './modules/reports/routes.js';
import { callsRouter, sweepExpiredDirectCalls } from './modules/calls/routes.js';
import { roomsRouter, sweepInactiveGroupRooms } from './modules/rooms/routes.js';
import { walletRouter } from './modules/wallets/routes.js';
import { paymentsRouter, sweepExpiredPaymentOrders } from './modules/payments/routes.js';
import { verificationRouter } from './modules/verification/routes.js';
import { creatorsRouter } from './modules/creators/routes.js';
import { privateSessionsRouter } from './modules/privateSessions/routes.js';
import { notificationsRouter } from './modules/notifications/routes.js';
import { adminRouter } from './modules/admin/routes.js';
import { analyticsRouter } from './modules/analytics/routes.js';
import { chatRouter } from './modules/chat/routes.js';

const app = express();
app.set('trust proxy', 1);
app.use(helmet());
app.use(cors({ origin: allowedOrigin, credentials: true }));
// gzip/br for JSON payloads — biggest win on slow mobile links.
// Skip tiny responses and already-compressed content types.
app.use(compression({ threshold: 1024, filter: (req, res) => {
  if (res.getHeader('content-type')?.toString().includes('image/')) return false;
  return compression.filter(req, res);
} }));
app.use(express.json({ limit: '1mb' }));
app.use(cookieParser());
app.use(apiLimiter);

// User-uploaded avatars (POST /profiles/avatar writes here)
const uploadsRoot = fileURLToPath(new URL('../uploads', import.meta.url));
app.use('/uploads', express.static(uploadsRoot, { maxAge: '7d', immutable: true }));

function dependencyHealth<T>(check: Promise<T>, fallback: T): Promise<T> {
  return new Promise((resolve) => {
    const timeout = setTimeout(() => resolve(fallback), 2000);
    check.then(
      (result) => {
        clearTimeout(timeout);
        resolve(result);
      },
      () => {
        clearTimeout(timeout);
        resolve(fallback);
      },
    );
  });
}

app.get('/api/health', async (_req, res) => {
  const [db, cache] = await Promise.all([
    dependencyHealth(prisma.$queryRaw`SELECT 1`.then(() => true), false),
    dependencyHealth(redisHealth(), false),
  ]);
  res.json({ status: db && cache ? 'ok' : 'degraded', db, redis: cache, env: env.NODE_ENV });
});

const v1 = express.Router();
// Ultra-light endpoint for the client's network-quality probe — no DB, no auth.
v1.get('/ping', (_req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true });
});
v1.use('/auth', authRouter);
v1.use('/profiles', profilesRouter);
v1.use('/blocks', blocksRouter);
v1.use('/reports', reportsRouter);
v1.use('/calls', callsRouter);
v1.use('/rooms', roomsRouter);
v1.use('/wallet', walletRouter);
v1.use('/payments', paymentsRouter);
v1.use('/verification', verificationRouter);
v1.use('/creators', creatorsRouter);
v1.use('/private-sessions', privateSessionsRouter);
v1.use('/notifications', notificationsRouter);
v1.use('/admin', adminRouter);
v1.use('/analytics', analyticsRouter);
v1.use('/chat', chatRouter);
app.use('/api/v1', v1);

app.use(notFound);
app.use(errorHandler);

const server = http.createServer(app);
initSocket(server);

const roomSweepTimer = setInterval(() => {
  void sweepInactiveGroupRooms().catch((error: unknown) => {
    console.error('[rooms] background presence sweep failed:', error);
  });
}, 30_000);
roomSweepTimer.unref();
const callSweepTimer = setInterval(() => {
  void sweepExpiredDirectCalls().catch((error: unknown) => {
    console.error('[calls] pending call sweep failed:', error);
  });
}, 5_000);
callSweepTimer.unref();
const paymentSweepTimer = setInterval(() => {
  void sweepExpiredPaymentOrders().catch((error: unknown) => {
    console.error('[payments] pending order sweep failed:', error);
  });
}, 60_000);
paymentSweepTimer.unref();
void sweepInactiveGroupRooms().catch((error: unknown) => {
  console.error('[rooms] initial presence sweep failed:', error);
});

const port = env.PORT ?? env.API_PORT;
server.listen(port, () => {
  console.log(`[promeethub-api] listening on http://localhost:${port}`);
});

process.on('SIGTERM', async () => {
  clearInterval(roomSweepTimer);
  clearInterval(callSweepTimer);
  clearInterval(paymentSweepTimer);
  await prisma.$disconnect();
  redis.disconnect();
  server.close(() => process.exit(0));
});
