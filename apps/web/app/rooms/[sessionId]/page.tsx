"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { GroupCallRoom } from "@/features/GroupCallRoom";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";

interface RoomInfo {
  id: string;
  name: string | null;
  inviteCode?: string | null;
  creatorId?: string | null;
  isCreator?: boolean;
  isMember?: boolean;
  canJoin?: boolean;
  status: string;
  participantCount: number;
  maxParticipants?: number;
}

export default function RoomPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const [room, setRoom] = useState<RoomInfo | null>(null);
  const [error, setError] = useState("");
  const [joined, setJoined] = useState(false);

  // Non-creator joiners land here via invite link — auto-join by fetching room then joining session
  useEffect(() => {
    api.get<{ room: RoomInfo }>(`/rooms/${sessionId}`)
      .then((d) => {
        setRoom(d.room);
        setJoined(true);
      })
      .catch((e) => setError(e instanceof ApiError ? e.message : "Room not found"));
  }, [sessionId]);

  const ended = useCallback(() => router.replace("/rooms"), [router]);

  if (error) {
    return (
      <AuthGuard>
        <div className="flex h-screen flex-col items-center justify-center gap-4 bg-bg">
          <Card><p className="text-danger">{error}</p></Card>
          <Button onClick={() => router.push("/rooms")}>Back to rooms</Button>
        </div>
      </AuthGuard>
    );
  }
  if (!room || !joined || !user) {
    return (
      <AuthGuard>
        <div className="flex h-screen items-center justify-center bg-bg">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </AuthGuard>
    );
  }

  // If user is not a participant yet (direct link without joining), prompt for the invite code
  const isParticipant = !!(room.isMember || room.isCreator);

  return (
    <AuthGuard>
      <div className="flex h-[100dvh] flex-col">
        <Nav />
        <div className="flex-1 overflow-hidden">
          {!isParticipant ? (
            <div className="flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
              <Card>
                <p className="font-semibold">{room.name ?? "Private room"}</p>
                <p className="mt-1 text-sm text-text-dim">{room.participantCount}{room.maxParticipants ? `/${room.maxParticipants}` : ""} participants</p>
                {room.canJoin === false ? (
                  <p className="mt-3 text-sm text-danger">This room is full.</p>
                ) : (
                  <p className="mt-3 text-sm text-text-dim">Ask the host for the invite code to join.</p>
                )}
              </Card>
              <Button onClick={() => router.push("/rooms")}>Back to rooms</Button>
            </div>
          ) : (
            <GroupCallRoom
              sessionId={sessionId}
              roomName={room.inviteCode ?? sessionId}
              inviteCode={room.inviteCode}
              isCreator={!!room.isCreator}
              onEnded={ended}
            />
          )}
        </div>
      </div>
    </AuthGuard>
  );
}
