"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { SOCKET_EVENTS } from "@vynk/shared";
import { useSocket } from "@/lib/socket";
import { api } from "@/lib/api";
import { Button } from "./ui";

interface IncomingCall {
  sessionId: string;
  roomName: string;
  caller: { id: string; displayName?: string; username?: string; avatarUrl?: string | null };
}

export function IncomingCall() {
  const socket = useSocket();
  const router = useRouter();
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

  return (
    <div className="safe-y fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[90dvh] w-full max-w-sm overflow-y-auto rounded-2xl border border-border bg-surface p-6 text-center">
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full bg-primary/20 text-2xl font-bold text-primary-light">
          {call.caller.displayName?.[0]?.toUpperCase() ?? call.caller.username?.[0]?.toUpperCase() ?? "?"}
        </div>
        <h2 className="text-xl font-bold">Incoming call</h2>
        <p className="mt-1 text-text-dim">{call.caller.displayName ?? call.caller.username}</p>
        <div className="mt-6 flex justify-center gap-3">
          <Button variant="danger" onClick={() => void decline()}>Decline</Button>
          <Button onClick={() => void accept()}>Accept</Button>
        </div>
      </div>
    </div>
  );
}
