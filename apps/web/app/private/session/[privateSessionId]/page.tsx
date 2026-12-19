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
import { getCallPartner } from "@/lib/callPartner";

export default function PrivateSessionPage({ params }: { params: Promise<{ privateSessionId: string }> }) {
  const { privateSessionId } = use(params);
  const router = useRouter();
  const socket = useSocket();
  const [showChat, setShowChat] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [partner, setPartner] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const [billed, setBilled] = useState<number | null>(null);

  useEffect(() => {
    setPartner(getCallPartner());
    socket?.emit("private-session:join", { privateSessionId });
    const onEnd = (payload: { privateSessionId: string; billedCredits?: number }) => {
      if (payload.privateSessionId === privateSessionId) {
        setBilled(payload.billedCredits ?? null);
      }
    };
    socket?.on("private-session:ended", onEnd);
    return () => { socket?.off("private-session:ended", onEnd); };
  }, [socket, privateSessionId]);

  const endSession = useCallback(async () => {
    await api.post(`/private-sessions/${privateSessionId}/end`).catch(() => {});
    router.replace("/private/requests");
  }, [privateSessionId, router]);

  if (billed !== null) {
    return (
      <AuthGuard>
        <div className="flex h-screen flex-col items-center justify-center gap-4">
          <h1 className="text-2xl font-bold">Sesión finalizada</h1>
          <p className="text-text-dim">Facturado: {billed} créditos</p>
          <button onClick={() => router.replace("/private/requests")} className="text-primary-light hover:underline">Volver a solicitudes</button>
        </div>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <div className="flex h-[100dvh] flex-col">
        <Nav />
        <div className="flex flex-1 overflow-hidden">
          <div className="relative flex-1">
            <CallRoom
              sessionId={privateSessionId}
              tokenEndpoint={`/private-sessions/${privateSessionId}/token`}
              partnerName={partner.name ?? undefined}
              onEnded={() => void endSession()}
              onReport={() => setReportOpen(true)}
            />
            <button
              onClick={() => setShowChat((v) => !v)}
              className="absolute right-4 top-20 z-10 rounded-full bg-black/50 p-3 text-white hover:bg-black/70 md:top-4"
              title="Chat"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </button>
          </div>
          {showChat && <div className="w-full border-l border-border bg-surface md:w-80"><ChatBox privateSessionId={privateSessionId} /></div>}
        </div>
        <ReportDialog open={reportOpen} onClose={() => setReportOpen(false)} reportedUserId={partner.id ?? ""} />
      </div>
    </AuthGuard>
  );
}
