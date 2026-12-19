"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { CallRoom } from "@/features/CallRoom";
import { ChatBox } from "@/features/ChatBox";
import { ReportDialog } from "@/components/ReportDialog";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { api } from "@/lib/api";
import { getCallPartner } from "@/lib/callPartner";

export default function CallPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const router = useRouter();
  const socket = useSocket();
  const [showChat, setShowChat] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [partner, setPartner] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  const [leaving, setLeaving] = useState(false);

  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    // Cancel any pending leave from a previous (StrictMode) unmount
    if (endTimer.current) { clearTimeout(endTimer.current); endTimer.current = null; }
    setPartner(getCallPartner());
    socket?.emit("call:join-room", { sessionId });
    return () => {
      // Debounce leave: StrictMode/remount cancels; real navigation emits after delay
      endTimer.current = setTimeout(() => socket?.emit("call:end", { sessionId }), 500);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId]);

  // Server-side events as backup to LiveKit's own disconnect detection
  useEffect(() => {
    const onEnded = () => { setLeaving(true); setTimeout(() => router.replace("/social/match"), 1500); };
    const onRejected = () => { setLeaving(true); setTimeout(() => router.replace("/social"), 1500); };
    const onNext = () => router.replace("/social/match");
    socket?.on(SOCKET_EVENTS.CALL_ENDED, onEnded);
    socket?.on(SOCKET_EVENTS.CALL_REJECTED, onRejected);
    socket?.on(SOCKET_EVENTS.CALL_NEXT, onNext);
    return () => {
      socket?.off(SOCKET_EVENTS.CALL_ENDED, onEnded);
      socket?.off(SOCKET_EVENTS.CALL_REJECTED, onRejected);
      socket?.off(SOCKET_EVENTS.CALL_NEXT, onNext);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId]);

  const endSession = useCallback(async (next = false) => {
    await api.post(`/calls/${sessionId}/end`).catch(() => {});
    router.replace(next ? "/social/match" : "/social");
  }, [sessionId, router]);

  const handleNext = useCallback(async () => {
    // End current session (partner auto-returns to matching) then rejoin queue
    await api.post(`/calls/${sessionId}/end`, { reason: "next" }).catch(() => {});
    router.replace("/social/match");
  }, [sessionId, router]);

  if (leaving) {
    return (
      <AuthGuard>
        <div className="flex h-screen items-center justify-center bg-bg">
          <p className="text-text-dim">La llamada ha terminado.</p>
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
              sessionId={sessionId}
              tokenEndpoint={`/calls/${sessionId}/token`}
              partnerName={partner.name ?? undefined}
              showNext
              onNext={() => void handleNext()}
              onEnded={() => void endSession(false)}
              onReport={() => setReportOpen(true)}
            />
            {/* Chat toggle floating */}
            <button
              onClick={() => setShowChat((v) => !v)}
              className="absolute right-4 top-20 z-10 rounded-full bg-black/50 p-3 text-white hover:bg-black/70 md:top-4"
              title="Chat"
            >
              <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
            </button>
          </div>
          {showChat && (
            <div className="w-full border-l border-border bg-surface md:w-80">
              <ChatBox sessionId={sessionId} />
            </div>
          )}
        </div>
        <ReportDialog
          open={reportOpen}
          onClose={() => setReportOpen(false)}
          reportedUserId={partner.id ?? ""}
          sessionId={sessionId}
        />
      </div>
    </AuthGuard>
  );
}
