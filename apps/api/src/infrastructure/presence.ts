import { redis } from './redis.js';

const socksKey = (userId: string) => `presence:socks:${userId}`;
const callKey = (userId: string) => `presence:call:${userId}`;
const PRESENCE_TTL_SECONDS = 90;

export async function markOnline(userId: string, socketId: string) {
  await redis.sadd(socksKey(userId), socketId);
  await redis.expire(socksKey(userId), PRESENCE_TTL_SECONDS);
}

export async function markOffline(userId: string, socketId: string) {
  await redis.srem(socksKey(userId), socketId);
}

export async function refreshOnline(userId: string) {
  await redis.expire(socksKey(userId), PRESENCE_TTL_SECONDS);
}

export async function expireExistingPresence() {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'presence:socks:*', 'COUNT', 100);
    if (keys.length > 0) {
      const pipeline = redis.pipeline();
      for (const key of keys) pipeline.expire(key, PRESENCE_TTL_SECONDS);
      const results = await pipeline.exec();
      for (const result of results ?? []) {
        if (result[0]) throw result[0];
      }
    }
    cursor = nextCursor;
  } while (cursor !== '0');
}

export async function setInCall(userId: string, on: boolean) {
  if (on) await redis.set(callKey(userId), '1', 'EX', 4 * 3600);
  else await redis.del(callKey(userId));
}

export interface Presence {
  online: boolean;
  inCall: boolean;
}

export async function getPresence(userIds: string[]): Promise<Map<string, Presence>> {
  const map = new Map<string, Presence>();
  if (userIds.length === 0) return map;
  const pipeline = redis.pipeline();
  for (const id of userIds) {
    pipeline.scard(socksKey(id));
    pipeline.exists(callKey(id));
  }
  const res = await pipeline.exec();
  userIds.forEach((id, i) => {
    const socks = Number(res?.[i * 2]?.[1] ?? 0);
    const call = Number(res?.[i * 2 + 1]?.[1] ?? 0);
    map.set(id, { online: socks > 0, inCall: call > 0 });
  });
  return map;
}
