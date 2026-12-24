"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Phone, PhoneOff } from "lucide-react";
import { SOCKET_EVENTS } from "@promeethub/shared";
import { useSocket } from "@/lib/socket";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { startCallTone, stopCallTone } from "@/lib/callTone";
import { setCallDirection } from "@/lib/callPartner";
import { Avatar } from "@/components/Avatar";

interface IncomingCall {
  sessionId: string;
  roomName: string;
  expiresAt: string;
  caller: { id: string; displayName?: string; username?: string; avatarUrl?: string | null };
}

export function IncomingCall() {
  const socket = useSocket();
  const router = useRouter();
  const { t } = useT();
  const [call, setCall] = useState<IncomingCall | null>(null);
  const [errorMessage, setErrorMessage] = useState("");
  const activeCall = useRef<IncomingCall | null>(null);

  useEffect(() => {
    if (!socket) return;
    const onIncoming = (payload: IncomingCall) => {
      if (Date.parse(payload.expiresAt) <= Date.now()) return;
      if (activeCall.current?.sessionId === payload.sessionId) return;
      if (activeCall.current) stopCallTone(activeCall.current.sessionId);
      activeCall.current = payload;
      setErrorMessage("");
      startCallTone(payload.sessionId, "incoming");
      // Warm the route bundle so Accept lands instantly
      router.prefetch(`/social/call/${payload.sessionId}`);
      setCall(payload);
    };
    const clearCall = (payload?: { sessionId?: string }) => {
      const current = activeCall.current;
      if (!current || (payload?.sessionId && current.sessionId !== payload.sessionId)) return;
      stopCallTone(current.sessionId);
      activeCall.current = null;
      setCall(null);
    };
    const onAccepted = (payload: { sessionId?: string }) => clearCall(payload);
    socket.on(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
    socket.on(SOCKET_EVENTS.CALL_ENDED, clearCall);
    socket.on(SOCKET_EVENTS.CALL_REJECTED, clearCall);
    socket.on(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
    return () => {
      socket.off(SOCKET_EVENTS.CALL_INCOMING, onIncoming);
      socket.off(SOCKET_EVENTS.CALL_ENDED, clearCall);
      socket.off(SOCKET_EVENTS.CALL_REJECTED, clearCall);
      socket.off(SOCKET_EVENTS.CALL_ACCEPTED, onAccepted);
      if (activeCall.current) stopCallTone(activeCall.current.sessionId);
      activeCall.current = null;
    };
  }, [socket]);

  useEffect(() => {
    if (!call) return;
    const timeout = window.setTimeout(() => {
      stopCallTone(call.sessionId);
      if (activeCall.current?.sessionId === call.sessionId) {
        activeCall.current = null;
        setCall(null);
      }
    }, Math.max(0, Date.parse(call.expiresAt) - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [call]);

  if (!call) return null;

  async function accept() {
    if (!call) return;
    const sessionId = call.sessionId;
    stopCallTone(sessionId);
    activeCall.current = null;
    setCallDirection("incoming");
    setCall(null);
    router.push(`/social/call/${sessionId}`);
  }

  async function decline() {
    if (!call) return;
    const sessionId = call.sessionId;
    stopCallTone(sessionId);
    try {
      await api.post(`/calls/${sessionId}/reject`);
      activeCall.current = null;
      setCall(null);
    } catch (error) {
      console.error("[calls] could not reject incoming call:", error);
      if (activeCall.current?.sessionId === sessionId) {
        setErrorMessage(t("incoming.rejectFailed"));
        startCallTone(sessionId, "incoming");
      }
    }
  }

  const name = call.caller.displayName ?? call.caller.username ?? "?";

  return (
    <div className="safe-y fixed inset-0 z-[var(--z-toast)] flex items-end justify-center bg-black/70 p-4 backdrop-blur-sm sm:items-center">
      <div className="rise-in w-full max-w-sm overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface shadow-[var(--shadow-lift)]">
        <div className="flex flex-col items-center px-6 pb-6 pt-8 text-center">
          <div className="relative mb-5">
            <span className="absolute -inset-1.5 animate-ping rounded-full bg-primary/25" />
            <Avatar
              src={call.caller.avatarUrl}
              name={name}
              className="relative h-16 w-16 rounded-full bg-primary-soft text-2xl font-semibold text-primary-light ring-1 ring-primary-light/30"
            />
          </div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-faint">{t("incoming.title")}</p>
          <h2 className="mt-1.5 font-display text-2xl font-medium">{name}</h2>
          {errorMessage && <p role="alert" className="mt-2 text-sm text-danger">{errorMessage}</p>}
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
