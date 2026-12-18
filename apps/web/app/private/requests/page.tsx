"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useSocket, SOCKET_EVENTS } from "@/lib/socket";
import { useAuth } from "@/stores/auth";

interface Request {
  id: string;
  status: string;
  durationMinutes: number;
  message?: string | null;
  createdAt: string;
  privateSession?: { id: string } | null;
  requester?: { profile?: { username?: string; displayName?: string } };
  creator?: { profile?: { username?: string; displayName?: string } };
}

export default function RequestsPage() {
  const socket = useSocket();
  const user = useAuth((s) => s.user);
  const isCreator = user?.role === "CREATOR" || user?.creatorProfile;
  const [incoming, setIncoming] = useState<Request[]>([]);
  const [outgoing, setOutgoing] = useState<Request[]>([]);
  const [tab, setTab] = useState<"incoming" | "outgoing">("outgoing");

  const load = () => {
    api.get<{ items: Request[] }>("/private-sessions/requests/incoming").then((d) => setIncoming(d.items)).catch(() => {});
    api.get<{ items: Request[] }>("/private-sessions/requests/outgoing").then((d) => setOutgoing(d.items)).catch(() => {});
  };

  useEffect(() => {
    load();
    const onReq = () => load();
    socket?.on(SOCKET_EVENTS.PRIVATE_SESSION_REQUESTED, onReq);
    socket?.on(SOCKET_EVENTS.PRIVATE_SESSION_ACCEPTED, onReq);
    socket?.on(SOCKET_EVENTS.PRIVATE_SESSION_REJECTED, onReq);
    return () => {
      socket?.off(SOCKET_EVENTS.PRIVATE_SESSION_REQUESTED, onReq);
      socket?.off(SOCKET_EVENTS.PRIVATE_SESSION_ACCEPTED, onReq);
      socket?.off(SOCKET_EVENTS.PRIVATE_SESSION_REJECTED, onReq);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [socket]);

  async function respond(id: string, action: "accept" | "reject") {
    await api.post(`/private-sessions/requests/${id}/${action}`).catch(() => {});
    load();
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-3xl px-4 py-8">
          <h1 className="mb-6 text-2xl font-bold">Session requests</h1>
          <div className="mb-4 flex gap-2">
            <button onClick={() => setTab("outgoing")} className={`rounded-lg px-4 py-2 text-sm ${tab === "outgoing" ? "bg-primary text-white" : "border border-border"}`}>Sent</button>
            {isCreator && (
              <button onClick={() => setTab("incoming")} className={`rounded-lg px-4 py-2 text-sm ${tab === "incoming" ? "bg-primary text-white" : "border border-border"}`}>Received</button>
            )}
          </div>

          <div className="space-y-3">
            {(tab === "outgoing" ? outgoing : incoming).map((r) => {
              const partner = tab === "outgoing" ? r.creator?.profile : r.requester?.profile;
              return (
                <Card key={r.id} className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold">{partner?.displayName ?? partner?.username ?? "User"}</p>
                    <p className="text-sm text-text-dim">{r.durationMinutes} min · {r.status}</p>
                    {r.message && <p className="mt-1 text-sm text-text-dim">"{r.message}"</p>}
                  </div>
                  {tab === "incoming" && r.status === "PENDING" ? (
                    <div className="flex gap-2">
                      <Button variant="danger" onClick={() => void respond(r.id, "reject")}>Reject</Button>
                      <Button onClick={() => void respond(r.id, "accept")}>Accept</Button>
                    </div>
                  ) : r.status === "ACCEPTED" && r.privateSession ? (
                    <Link href={`/private/session/${r.privateSession.id}`} className="text-sm text-primary-light hover:underline">Open session</Link>
                  ) : null}
                </Card>
              );
            })}
            {(tab === "outgoing" ? outgoing : incoming).length === 0 && (
              <Card><p className="text-text-dim">No requests.</p></Card>
            )}
          </div>
        </main>
      </div>
    </AuthGuard>
  );
}
