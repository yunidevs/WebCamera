import { redis } from './redis.js';

const socksKey = (userId: string) => `presence:socks:${userId}`;
const socketLeaseKey = (socketId: string) => `presence:socket-lease:${socketId}`;
const callKey = (userId: string) => `presence:call:${userId}`;
const onlineUsersKey = 'presence:online-users';
const PRESENCE_TTL_SECONDS = 90;

export async function markOnline(userId: string, socketId: string) {
  await redis.sadd(socksKey(userId), socketId);
  await redis.set(socketLeaseKey(socketId), '1', 'EX', PRESENCE_TTL_SECONDS);
  await redis.expire(socksKey(userId), PRESENCE_TTL_SECONDS);
  await redis.sadd(onlineUsersKey, userId);
}

export async function markOffline(userId: string, socketId: string): Promise<boolean> {
  await redis.del(socketLeaseKey(socketId));
  await redis.srem(socksKey(userId), socketId);
  const activeSockets = await getActiveSocketIds(userId);
  if (activeSockets.length === 0) {
    await redis.srem(onlineUsersKey, userId);
    return false;
  }
  return true;
}

export async function refreshOnline(userId: string, socketId: string) {
  await redis.sadd(socksKey(userId), socketId);
  await redis.set(socketLeaseKey(socketId), '1', 'EX', PRESENCE_TTL_SECONDS);
  await redis.expire(socksKey(userId), PRESENCE_TTL_SECONDS);
  await redis.sadd(onlineUsersKey, userId);
}

async function getActiveSocketIds(userId: string): Promise<string[]> {
  const key = socksKey(userId);
  const socketIds = await redis.smembers(key);
  if (socketIds.length === 0) return [];

  const pipeline = redis.pipeline();
  for (const socketId of socketIds) pipeline.exists(socketLeaseKey(socketId));
  const results = await pipeline.exec();
  const active: string[] = [];
  const stale: string[] = [];
  socketIds.forEach((socketId, index) => {
    const result = results?.[index];
    if (result?.[0]) throw result[0];
    if (Number(result?.[1] ?? 0) > 0) active.push(socketId);
    else stale.push(socketId);
  });
  if (stale.length > 0) await redis.srem(key, ...stale);
  return active;
}

export async function getOnlineUserIds(): Promise<string[]> {
  const userIds = await redis.smembers(onlineUsersKey);
  if (userIds.length === 0) return [];

  const activeSockets = await Promise.all(userIds.map((userId) => getActiveSocketIds(userId)));
  const online: string[] = [];
  const stale: string[] = [];
  userIds.forEach((userId, index) => {
    if (activeSockets[index]?.length) online.push(userId);
    else stale.push(userId);
  });
  if (stale.length > 0) await redis.srem(onlineUsersKey, ...stale);
  return online;
}

export async function expireExistingPresence() {
  let cursor = '0';
  do {
    const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'presence:socks:*', 'COUNT', 100);
    if (keys.length > 0) {
      const pipeline = redis.pipeline();
      for (const key of keys) {
        pipeline.expire(key, PRESENCE_TTL_SECONDS);
        const userId = key.slice('presence:socks:'.length);
        pipeline.sadd(onlineUsersKey, userId);
      }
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
  for (const id of userIds) pipeline.exists(callKey(id));
  const [activeSockets, res] = await Promise.all([
    Promise.all(userIds.map((id) => getActiveSocketIds(id))),
    pipeline.exec(),
  ]);
  userIds.forEach((id, i) => {
    const result = res?.[i];
    if (result?.[0]) throw result[0];
    map.set(id, { online: (activeSockets[i]?.length ?? 0) > 0, inCall: Number(result?.[1] ?? 0) > 0 });
  });
  return map;
}
