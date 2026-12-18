"use client";

import { use, useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { CallRoom } from "@/features/CallRoom";
import { ChatBox } from "@/features/ChatBox";
import { ReportDialog } from "@/components/ReportDialog";
import { api } from "@/lib/api";
import { useSocket } from "@/lib/socket";

export default function PrivateSessionPage({ params }: { params: Promise<{ privateSessionId: string }> }) {
  const { privateSessionId } = use(params);
  const router = useRouter();
  const socket = useSocket();
  const [showChat, setShowChat] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [partnerId, setPartnerId] = useState<string | null>(null);
  const [billed, setBilled] = useState<number | null>(null);

  useEffect(() => {
    socket?.emit("private-session:join", { privateSessionId });
    const onEnd = (payload: { privateSessionId: string; billedCredits?: number }) => {
      if (payload.privateSessionId === privateSessionId) {
        setBilled(payload.billedCredits ?? null);
        setTimeout(() => router.replace("/private/requests"), 3000);
      }
    };
    socket?.on("private-session:ended", onEnd);
    return () => { socket?.off("private-session:ended", onEnd); };
  }, [socket, privateSessionId, router]);

  useEffect(() => {
    api.get<{ items: { id: string; isRequester: boolean; partner?: { userId: string } }[] }>("/private-sessions/mine?pageSize=50")
      .then((d) => {
        const me = d.items.find((i) => i.id === privateSessionId);
        setPartnerId(me?.partner?.userId ?? null);
      })
      .catch(() => {});
  }, [privateSessionId]);

  const endSession = useCallback(async () => {
    await api.post(`/private-sessions/${privateSessionId}/end`).catch(() => {});
    router.replace("/private/requests");
  }, [privateSessionId, router]);

  if (billed !== null) {
    return (
      <AuthGuard>
        <div className="flex h-screen flex-col items-center justify-center gap-4">
          <h1 className="text-2xl font-bold">Session ended</h1>
          <p className="text-text-dim">Billed: {billed} credits</p>
          <p className="text-sm text-text-dim">Redirecting…</p>
        </div>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <div className="flex h-screen flex-col">
        <Nav />
        <div className="flex flex-1 overflow-hidden">
          <div className="flex-1">
            <CallRoom
              sessionId={privateSessionId}
              tokenEndpoint={`/private-sessions/${privateSessionId}/token`}
              onEnded={() => void endSession()}
              onReport={() => setReportOpen(true)}
            />
          </div>
          {showChat && <div className="w-80 border-l border-border"><ChatBox privateSessionId={privateSessionId} /></div>}
        </div>
        <div className="flex justify-center gap-3 border-t border-border bg-surface py-2">
          <button onClick={() => setShowChat((v) => !v)} className="rounded-lg px-4 py-2 text-sm hover:bg-surface-2">
            {showChat ? "Hide chat" : "Chat"}
          </button>
          <button onClick={() => setReportOpen(true)} className="rounded-lg px-4 py-2 text-sm text-red-300 hover:bg-surface-2">Report</button>
        </div>
        <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} reportedUserId={partnerId ?? ""} />
      </div>
    </AuthGuard>
  );
}
