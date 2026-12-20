import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { deleteRoom } from './livekit.js';

describe('LiveKit room deletion', () => {
  beforeEach(() => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    }));
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('deletes an existing room', async () => {
    const fetchRequest = vi.mocked(globalThis.fetch);
    await expect(deleteRoom('direct_test')).resolves.toBeUndefined();
    expect(fetchRequest).toHaveBeenCalled();
  });

  it('treats a LiveKit 404 not_found response as already deleted', async () => {
    const fetchRequest = vi.mocked(globalThis.fetch);
    fetchRequest.mockResolvedValue(new Response(
      JSON.stringify({ code: 'not_found', msg: 'requested room does not exist' }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    ));

    await expect(deleteRoom('group_test')).resolves.toBeUndefined();
  });

  it('propagates and logs errors other than room-not-found', async () => {
    const fetchRequest = vi.mocked(globalThis.fetch);
    fetchRequest.mockResolvedValue(new Response(
      JSON.stringify({ code: 'unavailable', msg: 'LiveKit unavailable' }),
      { status: 503, headers: { 'content-type': 'application/json' } },
    ));
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(deleteRoom('direct_test')).rejects.toMatchObject({ status: 503, code: 'unavailable' });
    expect(log).toHaveBeenCalledWith(
      '[livekit] deleteRoom direct_test failed:',
      expect.objectContaining({ status: 503, code: 'unavailable' }),
    );
  });

  it('does not treat unrelated 404 errors as successful deletion', async () => {
    const fetchRequest = vi.mocked(globalThis.fetch);
    fetchRequest.mockResolvedValue(new Response(
      JSON.stringify({ code: 'permission_denied', msg: 'Not allowed' }),
      { status: 404, headers: { 'content-type': 'application/json' } },
    ));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(deleteRoom('direct_test')).rejects.toMatchObject({ status: 404, code: 'permission_denied' });
  });

  it('allows concurrent cleanup requests when one wins and the other receives not_found', async () => {
    const fetchRequest = vi.mocked(globalThis.fetch);
    fetchRequest
      .mockResolvedValueOnce(new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } }))
      .mockResolvedValueOnce(new Response(
        JSON.stringify({ code: 'not_found', msg: 'requested room does not exist' }),
        { status: 404, headers: { 'content-type': 'application/json' } },
      ));

    await expect(Promise.all([deleteRoom('group_test'), deleteRoom('group_test')])).resolves.toEqual([
      undefined,
      undefined,
    ]);
  });
});
