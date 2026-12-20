import { beforeEach, describe, expect, it, vi } from 'vitest';

const { redis } = vi.hoisted(() => ({
  redis: {
    sadd: vi.fn(),
    expire: vi.fn(),
    srem: vi.fn(),
  },
}));

vi.mock('./redis.js', () => ({ redis }));

import { markOnline, refreshOnline } from './presence.js';

describe('socket presence leases', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('expires presence entries after a socket connects', async () => {
    await markOnline('user-1', 'socket-1');

    expect(redis.sadd).toHaveBeenCalledWith('presence:socks:user-1', 'socket-1');
    expect(redis.expire).toHaveBeenCalledWith('presence:socks:user-1', 90);
  });

  it('renews the lease while a socket remains active', async () => {
    await refreshOnline('user-1');

    expect(redis.expire).toHaveBeenCalledWith('presence:socks:user-1', 90);
  });
});
