"use client";

import { use, useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { CallRoom } from "@/features/CallRoom";
import { ChatBox } from "@/features/ChatBox";
import { ReportDialog } from "@/components/ReportDialog";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { api } from "@/lib/api";
import { getCallPartner } from "@/lib/callPartner";
import { useT } from "@/lib/i18n";
import { stopCallTone } from "@/lib/callTone";

export default function CallPage({ params }: { params: Promise<{ sessionId: string }> }) {
  const { sessionId } = use(params);
  const router = useRouter();
  const { t } = useT();
  const socket = useSocket();
  const [showChat, setShowChat] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [partner, setPartner] = useState<{ id: string | null; name: string | null; avatarUrl: string | null; gender: string | null }>({ id: null, name: null, avatarUrl: null, gender: null });
  const [leaving, setLeaving] = useState(false);
  const [callValid, setCallValid] = useState(false);

  const endTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    let cancelled = false;
    api.get<{ partner: { id: string; displayName: string | null; username: string | null; avatarUrl: string | null; gender: string | null } | null }>(`/calls/${sessionId}/availability`).then(({ partner: sessionPartner }) => {
      if (!cancelled) {
        const storedPartner = getCallPartner();
        setPartner({
          id: sessionPartner?.id ?? storedPartner.id,
          name: storedPartner.name ?? sessionPartner?.displayName ?? sessionPartner?.username ?? null,
          avatarUrl: sessionPartner?.avatarUrl ?? storedPartner.avatarUrl,
          gender: sessionPartner?.gender ?? storedPartner.gender,
        });
        setCallValid(true);
      }
    }).catch(() => {
      if (!cancelled) {
        setLeaving(true);
        window.setTimeout(() => router.replace("/social"), 1500);
      }
    });
    return () => { cancelled = true; };
  }, [sessionId, router]);

  useEffect(() => {
    if (!callValid) return;
    // Cancel any pending leave from a previous (StrictMode) unmount
    if (endTimer.current) { clearTimeout(endTimer.current); endTimer.current = null; }
    socket?.emit("call:join-room", { sessionId });
    return () => {
      // Debounce leave: StrictMode/remount cancels; real navigation emits after delay
      endTimer.current = setTimeout(() => socket?.emit("call:end", { sessionId }), 500);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [callValid, sessionId]);

  // Server-side events as backup to LiveKit's own disconnect detection
  useEffect(() => {
    const onEnded = (payload?: { sessionId?: string }) => {
      if (payload?.sessionId && payload.sessionId !== sessionId) return;
      stopCallTone(sessionId);
      setLeaving(true);
      setTimeout(() => router.replace("/social"), 1500);
    };
    const onRejected = onEnded;
    const onAccepted = (payload?: { sessionId?: string }) => {
      if (!payload?.sessionId || payload.sessionId === sessionId) stopCallTone(sessionId);
    };
    const onNext = () => router.replace("/social/match");
    socket?.on(SOCKET_EVENTS.CALL_ENDED, onEnded);
    socket?.on(SOCKET_EVENTS.CALL_REJECTED, onRejected);
    socket?.on(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
    socket?.on(SOCKET_EVENTS.CALL_NEXT, onNext);
    return () => {
      socket?.off(SOCKET_EVENTS.CALL_ENDED, onEnded);
      socket?.off(SOCKET_EVENTS.CALL_REJECTED, onRejected);
      socket?.off(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
      socket?.off(SOCKET_EVENTS.CALL_NEXT, onNext);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket, sessionId]);

  const endSession = useCallback(async (next = false) => {
    stopCallTone(sessionId);
    await api.post(`/calls/${sessionId}/end`).catch(() => {});
    router.replace(next ? "/social/match" : "/social");
  }, [sessionId, router]);

  const handleNext = useCallback(async () => {
    stopCallTone(sessionId);
    // End current session (partner auto-returns to matching) then rejoin queue
    await api.post(`/calls/${sessionId}/end`, { reason: "next" }).catch(() => {});
    router.replace("/social/match");
  }, [sessionId, router]);

  if (leaving) {
    return (
      <AuthGuard>
        <div className="flex h-[100dvh] items-center justify-center bg-bg">
          <p className="text-text-dim">{t("call.endedNotice")}</p>
        </div>
      </AuthGuard>
    );
  }

  if (!callValid) {
    return (
      <AuthGuard>
        <div className="flex h-[100dvh] items-center justify-center bg-bg">
          <p className="text-text-dim" aria-live="polite">…</p>
        </div>
      </AuthGuard>
    );
  }

  return (
    <AuthGuard>
      <div className="fixed inset-0 bg-black">
        <CallRoom
          sessionId={sessionId}
          tokenEndpoint={`/calls/${sessionId}/token`}
          partnerName={partner.name ?? undefined}
          partnerAvatarUrl={partner.avatarUrl}
          partnerGender={partner.gender}
          showNext
          onNext={() => void handleNext()}
          onEnded={() => void endSession(false)}
          onReport={() => setReportOpen(true)}
        >
          <button
            onClick={() => setShowChat((v) => !v)}
            aria-label="Chat"
            className="focus-ring flex h-11 w-11 items-center justify-center rounded-full bg-black/45 text-white ring-1 ring-white/15 backdrop-blur-md transition hover:bg-black/65"
          >
            <svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" /></svg>
          </button>
        </CallRoom>
        {showChat && (
          <div className="safe-y absolute inset-0 z-30 bg-bg/95 backdrop-blur-sm sm:inset-y-0 sm:left-auto sm:right-0 sm:w-96 sm:max-w-full sm:border-l sm:border-border sm:bg-surface">
            <ChatBox sessionId={sessionId} onClose={() => setShowChat(false)} />
          </div>
        )}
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
