"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone, PhoneOff } from "lucide-react";
import { SOCKET_EVENTS } from "@vynk/shared";
import { useSocket } from "@/lib/socket";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface IncomingCall {
  sessionId: string;
  roomName: string;
  caller: { id: string; displayName?: string; username?: string; avatarUrl?: string | null };
}

export function IncomingCall() {
  const socket = useSocket();
  const router = useRouter();
  const { t } = useT();
  const [call, setCall] = useState<IncomingCall | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onIncoming = (payload: IncomingCall) => {
      // Warm the route bundle so Accept lands instantly
      router.prefetch(`/social/call/${payload.sessionId}`);
      setCall(payload);
    };
    const onEnded = () => setCall(null);
    socket.on(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
    socket.on(SOCKET_EVENTS.CALL_ENDED, onEnded);
    socket.on(SOCKET_EVENTS.CALL_REJECTED, onEnded);
    return () => {
      socket.off(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
      socket.off(SOCKET_EVENTS.CALL_ENDED, onEnded);
      socket.off(SOCKET_EVENTS.CALL_REJECTED, onEnded);
    };
  }, [socket]);

  if (!call) return null;

  async function accept() {
    if (!call) return;
    const sessionId = call.sessionId;
    setCall(null);
    router.push(`/social/call/${sessionId}`);
  }

  async function decline() {
    if (!call) return;
    const sessionId = call.sessionId;
    setCall(null);
    // Dedicated reject path — cancels the session and notifies the caller
    await api.post(`/calls/${sessionId}/reject`).catch(() => {});
  }

  const name = call.caller.displayName ?? call.caller.username ?? "?";

  return (
    <div className="safe-y fixed inset-0 z-[var(--z-toast)] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center">
      <div className="rise-in w-full max-w-sm overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-lift)]">
        <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
          <div className="relative mb-5">
            <span className="absolute -inset-1.5 animate-ping rounded-full bg-primary/25" />
            <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-primary-soft text-2xl font-semibold text-primary-light ring-1 ring-primary-light/30">
              {name[0]?.toUpperCase()}
            </span>
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-faint">{t("incoming.title")}</p>
          <h2 className="mt-1.5 font-display text-2xl font-medium">{name}</h2>
          <div className="mt-7 flex w-full items-center justify-center gap-4">
            <button
              onClick={() => void decline()}
              aria-label={t("incoming.decline")}
              className="focus-ring flex h-14 w-14 items-center justify-center rounded-full bg-danger/90 text-white shadow-lg shadow-danger/30 transition hover:bg-danger active:scale-95"
            >
              <PhoneOff size={20} />
            </button>
            <button
              onClick={() => void accept()}
              aria-label={t("incoming.accept")}
              className="focus-ring flex h-14 w-14 items-center justify-center rounded-full bg-primary text-white shadow-[var(--shadow-glow-primary)] transition hover:bg-primary-strong active:scale-95"
            >
              <Phone size={20} />
            </button>
          </div>
          <div className="mt-4 flex w-full justify-between text-[11px] font-medium text-text-faint">
            <span className="w-14 text-center">{t("incoming.decline")}</span>
            <span className="w-14 text-center">{t("incoming.accept")}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
