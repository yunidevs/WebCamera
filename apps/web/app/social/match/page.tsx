"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { setCallPartner } from "@/lib/callPartner";
import { useAuth } from "@/stores/auth";

interface MatchPayload {
  sessionId: string;
  roomName: string;
  partner: { id: string; displayName?: string; username?: string; avatarUrl?: string | null };
}

export default function MatchPage() {
  const router = useRouter();
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const [status, setStatus] = useState<"searching" | "found">("searching");
  const [dots, setDots] = useState(0);
  const joined = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Cancel a pending debounced leave — a StrictMode/remount cycle must not
    // remove us from the queue
    if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null; }
    if (!socket || !user) return;

    const onFound = (payload: MatchPayload) => {
      setCallPartner(payload.partner.id, payload.partner.displayName ?? payload.partner.username ?? "Partner");
      setStatus("found");
      // Auto-connect like WarpMeet — no manual accept step
      router.replace(`/social/call/${payload.sessionId}`);
    };
    const onTimeout = (payload?: { reason?: string }) => {
      if (payload?.reason === "ONBOARDING_REQUIRED") {
        router.replace("/onboarding");
        return;
      }
      setStatus("searching");
    };
    // Re-join queue if the socket reconnects (socket.id changes, queue entry persists)
    const onReconnect = () => socket.emit(SOCKET_EVENTS.MATCHING_JOIN, { environment: "SOCIAL" });

    socket.on(SOCKET_EVENTS.MATCHING_FOUND, onFound);
    socket.on(SOCKET_EVENTS.MATCHING_TIMEOUT, onTimeout);
    socket.on("connect", onReconnect);

    if (!joined.current) {
      joined.current = true;
      setStatus("searching");
      socket.emit(SOCKET_EVENTS.MATCHING_JOIN, { environment: "SOCIAL" });
    }

    return () => {
      socket.off(SOCKET_EVENTS.MATCHING_FOUND, onFound);
      socket.off(SOCKET_EVENTS.MATCHING_TIMEOUT, onTimeout);
      socket.off("connect", onReconnect);
      // Debounce leave: instant remounts (StrictMode) cancel it before it
      // fires; a real unmount emits it after the delay
      leaveTimer.current = setTimeout(() => socket.emit(SOCKET_EVENTS.MATCHING_LEAVE), 400);
    };
  }, [socket, user, router]);

  useEffect(() => {
    const t = setInterval(() => setDots((d) => (d + 1) % 4), 500);
    return () => clearInterval(t);
  }, []);

  return (
    <AuthGuard>
      <div className="relative flex min-h-[100dvh] flex-col overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(142,42,78,0.14),transparent_65%)]" />
        <div className="relative">
          <Nav />
        </div>
        <main className="safe-y relative flex flex-1 flex-col items-center justify-center px-5 pb-28 pt-8">
          <div className="relative mb-8 flex h-24 w-24 items-center justify-center">
            <span className="absolute inset-0 animate-ping rounded-full bg-primary/20" />
            <span className="absolute inset-3 animate-pulse rounded-full border border-primary-light/40" />
            <span className="h-3 w-3 rounded-full bg-primary-light" />
          </div>
          <h1 className="font-display text-3xl font-medium md:text-4xl">
            Finding someone for you{".".repeat(dots)}
          </h1>
          <p className="mt-3 max-w-sm text-center text-sm text-text-dim">
            Hang tight — we&apos;ll connect you automatically the moment someone is available.
          </p>
          <button
            onClick={() => { socket?.emit(SOCKET_EVENTS.MATCHING_LEAVE); router.push("/social"); }}
            className="mt-10 rounded-full border border-border px-8 py-3 text-sm font-medium text-text-dim transition hover:border-danger/60 hover:text-danger"
          >
            Cancel
          </button>
        </main>
      </div>
    </AuthGuard>
  );
}
