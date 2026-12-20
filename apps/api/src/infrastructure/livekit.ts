import { AccessToken, RoomServiceClient } from 'livekit-server-sdk';
import { env } from '../config/env.js';

const roomService = new RoomServiceClient(env.LIVEKIT_URL.replace('ws://', 'http://').replace('wss://', 'https://'), env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET);

export interface LiveKitTokenParams {
  roomName: string;
  userId: string;
  displayName?: string;
  canPublish?: boolean;
  canSubscribe?: boolean;
}

export async function createLiveKitToken(params: LiveKitTokenParams): Promise<string> {
  const at = new AccessToken(env.LIVEKIT_API_KEY, env.LIVEKIT_API_SECRET, {
    identity: params.userId,
    name: params.displayName,
    ttl: '2h',
  });
  at.addGrant({
    room: params.roomName,
    roomJoin: true,
    canPublish: params.canPublish ?? true,
    canSubscribe: params.canSubscribe ?? true,
  });
  return at.toJwt();
}

export async function deleteRoom(roomName: string): Promise<void> {
  try {
    await roomService.deleteRoom(roomName);
  } catch (err) {
    if (isRoomNotFoundError(err)) return;
    console.error(`[livekit] deleteRoom ${roomName} failed:`, err);
    throw err;
  }
}

function isRoomNotFoundError(err: unknown): boolean {
  if (typeof err !== 'object' || err === null) return false;
  const error = err as { status?: unknown; code?: unknown };
  return error.status === 404 && error.code === 'not_found';
}

export async function listRooms() {
  return roomService.listRooms();
}

export async function listRoomParticipants(roomName: string) {
  return roomService.listParticipants(roomName);
}
