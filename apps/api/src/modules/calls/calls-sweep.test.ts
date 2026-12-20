import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  status: 'PENDING' as string,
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
vi.mock('../../infrastructure/livekit.js', () => ({
  createLiveKitToken: vi.fn(),
  deleteRoom: mocks.deleteRoom,
}));
vi.mock('../../infrastructure/socket.js', () => ({ getIo: () => null }));
vi.mock('../../middleware/auth.js', () => ({ requireAuth: vi.fn() }));
vi.mock('../../middleware/rateLimit.js', () => ({ strictLimiter: vi.fn() }));
vi.mock('../blocks/routes.js', () => ({ areBlocked: vi.fn() }));
vi.mock('./push.js', () => ({
  getPushPublicKey: vi.fn(),
  removePushSubscription: vi.fn(),
  savePushSubscription: vi.fn(),
  sendIncomingCallPush: vi.fn(),
}));

import { sweepExpiredDirectCalls } from './routes.js';

const staleCall = {
  id: 'session-1',
  roomName: 'direct_test',
  participants: [{ userId: 'caller' }, { userId: 'callee' }],
};

describe('expired direct-call cleanup', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.status = 'PENDING';
    mocks.findMany.mockResolvedValue([staleCall]);
    mocks.updateMany.mockImplementation(async ({ where, data }) => {
      if (mocks.status !== where.status) return { count: 0 };
      mocks.status = data.status;
      return { count: 1 };
    });
    mocks.updateParticipants.mockResolvedValue({ count: 2 });
    mocks.transaction.mockImplementation(async (run) => run({
      session: { updateMany: mocks.updateMany },
      sessionParticipant: { updateMany: mocks.updateParticipants },
    }));
    mocks.deleteRoom.mockResolvedValue(undefined);
  });

  it('lets only one of two concurrent sweeps claim and delete the same pending room', async () => {
    await Promise.all([sweepExpiredDirectCalls(), sweepExpiredDirectCalls()]);

    expect(mocks.deleteRoom).toHaveBeenCalledTimes(1);
    expect(mocks.status).toBe('CANCELLED');
  });

  it('does not delete a room if call finalization already changed the database state', async () => {
    mocks.status = 'ENDED';

    await sweepExpiredDirectCalls();

    expect(mocks.deleteRoom).not.toHaveBeenCalled();
    expect(mocks.updateParticipants).not.toHaveBeenCalled();
    expect(mocks.status).toBe('ENDED');
  });

  it('restores a pending call after a real LiveKit failure so a later sweep can retry', async () => {
    const error = new Error('LiveKit unavailable');
    mocks.deleteRoom.mockRejectedValueOnce(error);

    await expect(sweepExpiredDirectCalls()).rejects.toBe(error);
    expect(mocks.status).toBe('PENDING');

    await expect(sweepExpiredDirectCalls()).resolves.toBeUndefined();
    expect(mocks.deleteRoom).toHaveBeenCalledTimes(2);
    expect(mocks.status).toBe('CANCELLED');
  });
});
