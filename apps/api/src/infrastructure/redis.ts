import { Redis } from 'ioredis';
import { env } from '../config/env.js';

export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null, // required for BullMQ-style blocking commands
});

let lastRedisErrorAt = 0;
redis.on('error', (error) => {
  const now = Date.now();
  if (now - lastRedisErrorAt < 30_000) return;
  lastRedisErrorAt = now;
  const detail = error instanceof AggregateError
    ? error.errors.map((cause) => cause instanceof Error ? cause.message : String(cause)).join('; ')
    : error.message || error.name;
  console.error('[redis] connection error:', detail);
});

export async function redisHealth(): Promise<boolean> {
  if (redis.status !== 'ready') return false;

  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('Redis health check timed out')), 1500);
      }),
    ]);
    return response === 'PONG';
  } catch {
    return false;
  } finally {
    if (timeout) clearTimeout(timeout);
  }
}
