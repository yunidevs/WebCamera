"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { api } from "@/lib/api";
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
  const [status, setStatus] = useState<"idle" | "searching" | "found">("idle");
  const [match, setMatch] = useState<MatchPayload | null>(null);
  const joined = useRef(false);

  useEffect(() => {
    if (!socket || !user || joined.current) return;
    joined.current = true;
    setStatus("searching");

    const onFound = (payload: MatchPayload) => {
      setMatch(payload);
      setStatus("found");
    };
    const onSearching = () => setStatus("searching");
    const onTimeout = () => setStatus("idle");

    socket.on(SOCKET_EVENTS.MATCHING_FOUND, onFound);
    socket.on(SOCKET_EVENTS.MATCHING_SEARCHING, onSearching);
    socket.on(SOCKET_EVENTS.MATCHING_TIMEOUT, onTimeout);
    socket.emit(SOCKET_EVENTS.MATCHING_JOIN, { environment: "SOCIAL" });

    return () => {
      socket.off(SOCKET_EVENTS.MATCHING_FOUND, onFound);
      socket.off(SOCKET_EVENTS.MATCHING_SEARCHING, onSearching);
      socket.off(SOCKET_EVENTS.MATCHING_TIMEOUT, onTimeout);
      socket.emit(SOCKET_EVENTS.MATCHING_LEAVE);
    };
  }, [socket, user]);

  async function accept() {
    if (!match) return;
    sessionStorage.setItem("callPartnerId", match.partner.id);
    router.push(`/social/call/${match.sessionId}`);
  }

  async function skip() {
    if (!match) return;
    await api.post(`/calls/${match.sessionId}/end`).catch(() => {});
    setMatch(null);
    setStatus("searching");
    socket?.emit(SOCKET_EVENTS.MATCHING_JOIN, { environment: "SOCIAL" });
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto flex max-w-lg flex-col items-center px-4 py-24">
          <Card className="w-full text-center">
            {status === "searching" && (
              <>
                <div className="mx-auto mb-4 h-12 w-12 animate-ping rounded-full bg-primary/30" />
                <h1 className="text-2xl font-bold">Finding someone…</h1>
                <p className="mt-2 text-text-dim">Matching you with the next available person.</p>
                <Button variant="secondary" className="mt-6" onClick={() => { socket?.emit(SOCKET_EVENTS.MATCHING_LEAVE); router.push("/social"); }}>
                  Cancel
                </Button>
              </>
            )}
            {status === "found" && match && (
              <>
                <h1 className="text-2xl font-bold">It's a match!</h1>
                <p className="mt-2 text-text-dim">
                  You matched with <span className="font-semibold text-text">{match.partner.displayName ?? match.partner.username}</span>
                </p>
                <div className="mt-6 flex justify-center gap-3">
                  <Button variant="danger" onClick={() => void skip()}>Skip</Button>
                  <Button onClick={() => void accept()}>Start call</Button>
                </div>
              </>
            )}
            {status === "idle" && (
              <>
                <h1 className="text-2xl font-bold">Ready when you are</h1>
                <Button className="mt-6" onClick={() => { joined.current = false; setStatus("searching"); socket?.emit(SOCKET_EVENTS.MATCHING_JOIN, { environment: "SOCIAL" }); }}>
                  Find a match
                </Button>
              </>
            )}
          </Card>
        </main>
      </div>
    </AuthGuard>
  );
}
