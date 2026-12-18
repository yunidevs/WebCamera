"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { CallRoom } from "@/features/CallRoom";
import { ChatBox } from "@/features/ChatBox";
import { ReportDialog } from "@/components/ReportDialog";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { api } from "@/lib/api";

export default function CallPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const router = useRouter();
  const socket = useSocket();
  const [showChat, setShowChat] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [partnerId, setPartnerId] = useState<string | null>(null);

  useEffect(() => {
    setPartnerId(sessionStorage.getItem("callPartnerId"));
  }, []);

  useEffect(() => {
    socket?.emit("call:join-room", { sessionId });
    return () => { socket?.emit("call:end", { sessionId }); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  useEffect(() => {
    const onEnded = () => router.replace("/social");
    socket?.on(SOCKET_EVENTS.CALL_ENDED, onEnded);
    socket?.on(SOCKET_EVENTS.CALL_PARTICIPANT_DISCONNECTED, () => {});
    return () => { socket?.off(SOCKET_EVENTS.CALL_ENDED, onEnded); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId]);

  const endSession = useCallback(async () => {
    await api.post(`/calls/${sessionId}/end`).catch(() => {});
    router.replace("/social");
  }, [sessionId, router]);

  return (
    <AuthGuard>
      <div className="flex h-screen flex-col">
        <Nav />
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1">
            <CallRoom
              sessionId={sessionId}
              tokenEndpoint={`/calls/${sessionId}/token`}
              onEnded={() => void endSession()}
              onReport={() => setReportOpen(true)}
            />
          </div>
          {showChat && (
            <div className="w-80 border-l border-border">
              <ChatBox sessionId={sessionId} />
            </div>
          )}
        </div>
        <div className="flex justify-center gap-3 border-t border-border bg-surface py-2">
          <button onClick={() => setShowChat((v) => !v)} className="rounded-lg px-4 py-2 text-sm hover:bg-surface-2">
            {showChat ? "Hide chat" : "Chat"}
          </button>
          <button onClick={() => setReportOpen(true)} className="rounded-lg px-4 py-2 text-sm text-red-300 hover:bg-surface-2">
            Report
          </button>
        </div>
        <ReportDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          reportedUserId={partnerId ?? ""}
          sessionId={sessionId}
        />
      </div>
    </AuthGuard>
  );
}
