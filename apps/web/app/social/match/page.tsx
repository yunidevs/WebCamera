"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { setCallPartner } from "@/lib/callPartner";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";
import Image from "next/image";

// Decorative portraits drifting around the radar — they visualize the search,
// they are NOT presented as matched profiles.
const RADAR_PHOTOS = [
  { src: "photo-1494790108377-be9c29b29330", r: 92, d: 16, fd: 4.2, delay: 0 },
  { src: "photo-1544005313-94ddf0286df2", r: 72, d: 12, fd: 5.1, delay: 0.6 },
  { src: "photo-1438761681033-6461ffad8d80", r: 56, d: 19, fd: 3.8, delay: 1.1 },
  { src: "photo-1524250502761-1ac6f2e30d43", r: 84, d: 14, fd: 4.6, delay: 0.3 },
  { src: "photo-1487412720507-e7ab37603c6f", r: 62, d: 21, fd: 5.4, delay: 1.6 },
  { src: "photo-1524504388940-b1c1722653e1", r: 48, d: 10, fd: 4.9, delay: 0.9 },
].map((p) => ({
  ...p,
  url: `https://images.unsplash.com/${p.src}?auto=format&fit=crop&w=128&h=128&q=70`,
}));

function MatchRadar() {
  return (
    <div className="relative mb-8 h-56 w-56 sm:h-64 sm:w-64" aria-hidden>
      {/* range rings */}
      <div className="absolute inset-0 rounded-full border border-primary-light/15" />
      <div className="absolute inset-7 rounded-full border border-primary-light/15" />
      <div className="absolute inset-14 rounded-full border border-primary-light/20" />
      {/* rotating sweep */}
      <div
        className="radar-sweep absolute inset-0 rounded-full"
        style={{ background: "conic-gradient(from 0deg, rgba(83,109,255,0.4), rgba(83,109,255,0.08) 55deg, transparent 80deg)" }}
      />
      <div className="absolute inset-0 rounded-full bg-[radial-gradient(circle_at_center,rgba(83,109,255,0.14),transparent_68%)]" />
      {/* orbiting portraits */}
      {RADAR_PHOTOS.map((p) => (
        <div
          key={p.src}
          className="radar-orbit absolute inset-0"
          style={{ "--orbit-d": `${p.d}s` } as CSSProperties}
        >
          <div
            className="absolute left-1/2 top-1/2"
            style={{ transform: `translate(-50%, -50%) translateY(-${p.r}px)` }}
          >
            <div
              className="radar-counter relative h-11 w-11 overflow-hidden rounded-full ring-2 ring-primary-light/40"
              style={{ "--orbit-d": `${p.d}s` } as CSSProperties}
            >
              <div
                className="radar-fade h-full w-full"
                style={{ "--fade-d": `${p.fd}s`, animationDelay: `${p.delay}s` } as CSSProperties}
              >
                <Image src={p.url} alt="" fill sizes="44px" className="object-cover" />
              </div>
            </div>
          </div>
        </div>
      ))}
      {/* core */}
      <div className="absolute left-1/2 top-1/2 flex h-12 w-12 -translate-x-1/2 -translate-y-1/2 items-center justify-center">
        <span className="absolute inset-0 animate-ping rounded-full bg-primary/25" />
        <span className="relative h-8 w-8 rounded-full bg-primary-soft ring-1 ring-primary-light/50" />
      </div>
    </div>
  );
}

interface MatchPayload {
  sessionId: string;
  roomName: string;
  partner: { id: string; displayName?: string; username?: string; avatarUrl?: string | null; gender?: string | null };
}

export default function MatchPage() {
  const router = useRouter();
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const { t } = useT();
  const [status, setStatus] = useState<"searching" | "found">("searching");
  const joined = useRef(false);
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Cancel a pending debounced leave — a StrictMode/remount cycle must not
    // remove us from the queue
    if (leaveTimer.current) { clearTimeout(leaveTimer.current); leaveTimer.current = null; }
    if (!socket || !user) return;

    const onFound = (payload: MatchPayload) => {
      setCallPartner(payload.partner.id, payload.partner.displayName ?? payload.partner.username ?? "Partner", payload.partner);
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

  return (
    <AuthGuard>
      <div className="relative flex min-h-[100dvh] flex-col overflow-hidden">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(83,109,255,0.09),transparent_65%)]" />
        <div className="relative">
          <Nav />
        </div>
        <main className="safe-y relative flex flex-1 flex-col items-center justify-center px-5 pb-28 pt-8">
          <MatchRadar />
          <h1 className="font-display text-4xl font-medium md:text-5xl">
            {t("match.finding")}…
          </h1>
          <p className="mt-3 max-w-sm text-center text-sm text-text-dim">
            {t("match.hangTight")}
          </p>
          <button
            onClick={() => { socket?.emit(SOCKET_EVENTS.MATCHING_LEAVE); router.push("/social"); }}
            className="focus-ring mt-10 rounded-full border border-border-strong px-8 py-3 text-sm font-medium text-text-dim transition hover:border-danger/60 hover:text-danger"
          >
            {t("match.cancel")}
          </button>
        </main>
      </div>
    </AuthGuard>
  );
}
