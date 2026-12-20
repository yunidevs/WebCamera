"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { GroupCallRoom } from "@/features/GroupCallRoom";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";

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
  const { t } = useT();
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
      .catch((e) => setError(e instanceof ApiError ? e.message : t("rooms.notFound")));
  }, [sessionId]);

  const ended = useCallback(() => router.replace("/rooms"), [router]);

  if (error) {
    return (
      <AuthGuard>
        <div className="flex h-[100dvh] flex-col items-center justify-center gap-4 bg-bg p-6">
          <Card className="w-full max-w-sm"><p className="text-danger">{error}</p></Card>
          <Button onClick={() => router.push("/rooms")}>{t("rooms.backToRooms")}</Button>
        </div>
      </AuthGuard>
    );
  }
  if (!room || !joined || !user) {
    return (
      <AuthGuard>
        <div className="flex h-[100dvh] items-center justify-center bg-bg">
          <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
        </div>
      </AuthGuard>
    );
  }

  // If user is not a participant yet (direct link without joining), prompt for the invite code
  const isParticipant = !!(room.isMember || room.isCreator);

  return (
    <AuthGuard>
      <div className="fixed inset-0 bg-black">
        {!isParticipant ? (
          <div className="safe-y flex h-full flex-col items-center justify-center gap-4 bg-bg p-6 text-center">
            <Card className="w-full max-w-sm">
              <p className="font-semibold">{room.name ?? t("rooms.privateRoom")}</p>
              <p className="mt-1 text-sm text-text-dim">{t("rooms.participants", { count: `${room.participantCount}${room.maxParticipants ? `/${room.maxParticipants}` : ""}` })}</p>
              {room.canJoin === false ? (
                <p className="mt-3 text-sm text-danger">{t("rooms.roomFull")}</p>
              ) : (
                <p className="mt-3 text-sm text-text-dim">{t("rooms.askHost")}</p>
              )}
            </Card>
            <Button onClick={() => router.push("/rooms")}>{t("rooms.backToRooms")}</Button>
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
    </AuthGuard>
  );
}
