import { beforeEach, describe, expect, it, vi } from 'vitest';

const { redis, pipeline } = vi.hoisted(() => {
  const pipeline = {
    exists: vi.fn(),
    exec: vi.fn(),
  };
  return {
    pipeline,
    redis: {
    sadd: vi.fn(),
    expire: vi.fn(),
    srem: vi.fn(),
    set: vi.fn(),
    del: vi.fn(),
    smembers: vi.fn(),
    pipeline: vi.fn(() => pipeline),
    },
  };
});

vi.mock('./redis.js', () => ({ redis }));

import { getOnlineUserIds, markOffline, markOnline, refreshOnline } from './presence.js';

describe('socket presence leases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('expires presence entries after a socket connects', async () => {
    await markOnline('user-1', 'socket-1');

    expect(redis.sadd).toHaveBeenCalledWith('presence:socks:user-1', 'socket-1');
    expect(redis.set).toHaveBeenCalledWith('presence:socket-lease:socket-1', '1', 'EX', 90);
    expect(redis.expire).toHaveBeenCalledWith('presence:socks:user-1', 90);
    expect(redis.sadd).toHaveBeenCalledWith('presence:online-users', 'user-1');
  });

  it('renews the lease while a socket remains active', async () => {
    await refreshOnline('user-1', 'socket-1');

    expect(redis.sadd).toHaveBeenCalledWith('presence:socks:user-1', 'socket-1');
    expect(redis.set).toHaveBeenCalledWith('presence:socket-lease:socket-1', '1', 'EX', 90);
    expect(redis.expire).toHaveBeenCalledWith('presence:socks:user-1', 90);
    expect(redis.sadd).toHaveBeenCalledWith('presence:online-users', 'user-1');
  });

  it('returns only users with a live socket lease and prunes stale index entries', async () => {
    redis.smembers.mockImplementation(async (key: string) => {
      if (key === 'presence:online-users') return ['online-user', 'stale-user'];
      if (key === 'presence:socks:online-user') return ['socket-live'];
      return [];
    });
    pipeline.exec.mockResolvedValue([[null, 1]]);

    await expect(getOnlineUserIds()).resolves.toEqual(['online-user']);
    expect(redis.srem).toHaveBeenCalledWith('presence:online-users', 'stale-user');
  });

  it('does not prune presence entries when Redis pipeline reports an error', async () => {
    redis.smembers.mockImplementation(async (key: string) => (
      key === 'presence:online-users' ? ['user-1'] : ['socket-1']
    ));
    const error = new Error('Redis read failed');
    pipeline.exec.mockResolvedValue([[error, null]]);

    await expect(getOnlineUserIds()).rejects.toThrow('Redis read failed');
    expect(redis.srem).not.toHaveBeenCalled();
  });

  it('keeps a user online while another socket remains leased', async () => {
    redis.smembers.mockResolvedValue(['socket-2']);
    pipeline.exec.mockResolvedValue([[null, 1]]);

    await expect(markOffline('user-1', 'socket-1')).resolves.toBe(true);
    expect(redis.del).toHaveBeenCalledWith('presence:socket-lease:socket-1');
    expect(redis.srem).toHaveBeenCalledWith('presence:socks:user-1', 'socket-1');
    expect(redis.srem).not.toHaveBeenCalledWith('presence:online-users', 'user-1');
  });
});
