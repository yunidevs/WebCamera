"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { Users, Copy, DoorOpen, Video } from "lucide-react";

interface Room {
  id: string;
  name: string | null;
  inviteCode: string | null;
  creatorId: string | null;
  isCreator: boolean;
  maxParticipants: number;
  status: string;
  participantCount: number;
  participants: { userId: string; displayName?: string | null; avatarUrl?: string | null; isSelf?: boolean }[];
}

export default function RoomsPage() {
  const router = useRouter();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Room | null>(null);

  const load = () => api.get<{ items: Room[] }>("/rooms").then((d) => setRooms(d.items)).catch(() => {}).finally(() => setLoading(false));
  useEffect(() => { void load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);

  async function create() {
    setBusy(true); setError("");
    try {
      const d = await api.post<{ room: Room }>("/rooms", { name: name.trim() || undefined });
      setCreated(d.room);
      router.push(`/rooms/${d.room.id}`);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not create room"); setBusy(false); }
  }

  async function join() {
    setBusy(true); setError("");
    try {
      const d = await api.post<{ room: Room }>("/rooms/join", { code: code.trim() });
      router.push(`/rooms/${d.room.id}`);
    } catch (e) { setError(e instanceof ApiError ? e.message : "Could not join"); setBusy(false); }
  }

  function copyInvite(r: Room) {
    const url = `${window.location.origin}/rooms/join/${r.inviteCode}`;
    void navigator.clipboard.writeText(url);
  }

  return (
    <AuthGuard>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="safe-y mx-auto max-w-4xl px-4 py-6 sm:py-8">
          <h1 className="font-display text-3xl font-semibold">Group rooms</h1>
          <p className="mt-1 text-sm text-text-dim">Video calls with up to 8 people.</p>

          {error && <p className="mt-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">{error}</p>}

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {/* create */}
            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold"><Video size={18} className="text-primary-light" /> Create a room</h2>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="Room name (optional)" maxLength={60} />
              <Button onClick={() => void create()} disabled={busy} className="w-full">Create & join</Button>
            </Card>
            {/* join */}
            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold"><DoorOpen size={18} className="text-primary-light" /> Join with code</h2>
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder="Invite code" />
              <Button variant="secondary" onClick={() => void join()} disabled={busy || code.trim().length < 4} className="w-full">Join room</Button>
            </Card>
          </div>

          {created && (
            <Card className="mt-4 flex items-center justify-between">
              <div>
                <p className="font-semibold">{created.name ?? "Your room"}</p>
                <p className="font-mono text-sm text-primary-light">{created.inviteCode}</p>
              </div>
              <Button variant="secondary" onClick={() => copyInvite(created)}><Copy size={14} className="mr-1 inline" /> Copy link</Button>
            </Card>
          )}

          {/* active rooms */}
          <h2 className="mb-3 mt-10 flex items-center gap-2 text-lg font-semibold"><Users size={18} /> Active rooms</h2>
          {loading ? <p className="text-text-dim">Loading…</p> : rooms.length === 0 ? (
            <p className="text-sm text-text-dim">No active rooms right now — create one!</p>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2">
              {rooms.map((r) => (
                <Card key={r.id} className="flex items-center justify-between gap-2 !p-4">
                  <div className="flex items-center gap-3">
                    <div className="flex -space-x-2">
                      {r.participants.slice(0, 4).map((p) => (
                        <Avatar key={p.userId} src={p.avatarUrl} name={p.displayName} className="h-8 w-8 rounded-full ring-2 ring-surface" />
                      ))}
                    </div>
                    <div>
                      <p className="text-sm font-semibold">{r.name ?? "Room"}</p>
                      <p className="text-xs text-text-dim">{r.participantCount}/{r.maxParticipants} · {r.inviteCode}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <Button variant="ghost" onClick={() => copyInvite(r)} title="Copy invite"><Copy size={14} /></Button>
                    <Button onClick={() => router.push(`/rooms/${r.id}`)} disabled={r.participantCount >= r.maxParticipants} className="!min-h-11 shrink-0 !px-4 text-xs">
                      {r.participantCount >= r.maxParticipants ? "Full" : "Join"}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
