import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  status: 'ACTIVE' as string,
  findMany: vi.fn(),
  updateMany: vi.fn(),
  updateParticipants: vi.fn(),
  transaction: vi.fn(),
  deleteRoom: vi.fn(),
}));

vi.mock('../../infrastructure/prisma.js', () => ({
  prisma: {
    session: { findMany: mocks.findMany, updateMany: mocks.updateMany },
    sessionParticipant: { updateMany: mocks.updateParticipants },
    $transaction: mocks.transaction,
  },
}));
vi.mock('../../infrastructure/redis.js', () => ({
  redis: { mget: vi.fn(), del: vi.fn() },
}));
vi.mock('../../infrastructure/livekit.js', () => ({ deleteRoom: mocks.deleteRoom }));
vi.mock('../../infrastructure/socket.js', () => ({ getIo: () => null }));
vi.mock('../../middleware/auth.js', () => ({ requireAuth: vi.fn() }));
vi.mock('../../middleware/rateLimit.js', () => ({ strictLimiter: vi.fn() }));

import { sweepInactiveGroupRooms } from './routes.js';

const inactiveRoom = {
  id: 'group-session-1',
  roomName: 'group_test',
  createdAt: new Date(Date.now() - 10 * 60 * 1000),
  participants: [],
};

describe('inactive group-room cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.status = 'ACTIVE';
    mocks.findMany.mockResolvedValue([inactiveRoom]);
    mocks.updateMany.mockImplementation(async ({ where, data }) => {
      if (mocks.status !== where.status) return { count: 0 };
      mocks.status = data.status;
      return { count: 1 };
    });
    mocks.updateParticipants.mockResolvedValue({ count: 0 });
    mocks.transaction.mockImplementation(async (run) => run({
      session: { updateMany: mocks.updateMany },
      sessionParticipant: { updateMany: mocks.updateParticipants },
    }));
    mocks.deleteRoom.mockResolvedValue(undefined);
  });

  it('shares an in-flight sweep so concurrent cleanup runs delete a room once', async () => {
    await Promise.all([sweepInactiveGroupRooms(), sweepInactiveGroupRooms()]);

    expect(mocks.findMany).toHaveBeenCalledTimes(1);
    expect(mocks.deleteRoom).toHaveBeenCalledTimes(1);
    expect(mocks.status).toBe('ENDED');
  });

  it('does not delete a group room already ended by a concurrent finalizer', async () => {
    mocks.status = 'ENDED';

    await sweepInactiveGroupRooms();

    expect(mocks.deleteRoom).not.toHaveBeenCalled();
    expect(mocks.status).toBe('ENDED');
  });

  it('reopens the room if LiveKit fails so a later sweep can retry', async () => {
    mocks.deleteRoom.mockRejectedValueOnce(new Error('LiveKit unavailable'));

    await expect(sweepInactiveGroupRooms()).rejects.toThrow('LiveKit unavailable');
    expect(mocks.status).toBe('ACTIVE');

    await expect(sweepInactiveGroupRooms()).resolves.toBeUndefined();
    expect(mocks.deleteRoom).toHaveBeenCalledTimes(2);
    expect(mocks.status).toBe('ENDED');
  });
});
