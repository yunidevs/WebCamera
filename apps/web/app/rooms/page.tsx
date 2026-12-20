"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { useT } from "@/lib/i18n";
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
  const { t } = useT();
  const [rooms, setRooms] = useState<Room[]>([]);
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [created, setCreated] = useState<Room | null>(null);
  const [selectedRoom, setSelectedRoom] = useState<Room | null>(null);

  const load = () => api.get<{ items: Room[] }>("/rooms")
    .then((d) => { setRooms(d.items); setError(""); })
    .catch((e) => setError(e instanceof ApiError ? e.message : t("rooms.couldNotLoad")))
    .finally(() => setLoading(false));
  useEffect(() => { void load(); const t = setInterval(load, 10000); return () => clearInterval(t); }, []);

  async function create() {
    setBusy(true); setError("");
    try {
      const d = await api.post<{ room: Room }>("/rooms", { name: name.trim() || undefined });
      setCreated(d.room);
      router.push(`/rooms/${d.room.id}`);
    } catch (e) { setError(e instanceof ApiError ? e.message : t("rooms.couldNotCreate")); setBusy(false); }
  }

  async function join() {
    setBusy(true); setError("");
    try {
      const d = await api.post<{ room: Room }>("/rooms/join", {
        code: code.trim(),
        ...(selectedRoom ? { roomId: selectedRoom.id } : {}),
      });
      router.push(`/rooms/${d.room.id}`);
    } catch (e) { setError(e instanceof ApiError ? e.message : t("rooms.couldNotJoin")); setBusy(false); }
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
          <h1 className="font-display text-4xl font-medium tracking-tight">{t("rooms.title")}</h1>
          <p className="mt-2 text-sm text-text-dim">{t("rooms.subtitle")}</p>

          {error && <p className="mt-4 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-red-300">{error}</p>}

          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {/* create */}
            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold"><Video size={18} className="text-primary-light" /> {t("rooms.create")}</h2>
              <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={t("rooms.roomName")} maxLength={60} />
              <Button onClick={() => void create()} disabled={busy} className="w-full">{t("rooms.createJoin")}</Button>
            </Card>
            {/* join */}
            <Card className="space-y-3">
              <h2 className="flex items-center gap-2 font-semibold"><DoorOpen size={18} className="text-primary-light" /> {t("rooms.joinCode")}</h2>
              <Input value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} placeholder={t("rooms.inviteCode")} />
              <Button variant="secondary" onClick={() => void join()} disabled={busy || code.trim().length < 4} className="w-full">{t("rooms.joinRoom")}</Button>
            </Card>
          </div>

          {created && (
            <Card className="mt-4 flex items-center justify-between">
              <div>
                <p className="font-semibold">{created.name ?? t("rooms.yourRoom")}</p>
                <p className="font-mono text-sm text-primary-light">{created.inviteCode}</p>
              </div>
              <Button variant="secondary" onClick={() => copyInvite(created)}><Copy size={14} className="mr-1 inline" /> {t("rooms.copyLink")}</Button>
            </Card>
          )}

          {/* active rooms */}
          <h2 className="mb-3 mt-10 flex items-center gap-2 font-display text-2xl font-medium"><Users size={18} className="text-primary-light" /> {t("rooms.active")}</h2>
          {loading ? <p className="text-text-dim">{t("common.loading")}</p> : rooms.length === 0 ? (
            <p className="text-sm text-text-dim">{t("rooms.none")}</p>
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
                      <p className="text-sm font-semibold">{r.name ?? t("rooms.room")}</p>
                      <p className="text-xs text-text-dim">{r.participantCount}/{r.maxParticipants} · {r.inviteCode ?? t("rooms.codeRequired")}</p>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    {r.inviteCode && (
                      <Button variant="ghost" onClick={() => copyInvite(r)} title={t("rooms.copyInvite")}><Copy size={14} /></Button>
                    )}
                    <Button
                      onClick={() => { setSelectedRoom(r); setCode(""); setError(""); }}
                      disabled={r.participantCount >= r.maxParticipants}
                      className="!min-h-11 shrink-0 !px-4 text-xs"
                    >
                      {r.participantCount >= r.maxParticipants ? t("rooms.full") : t("rooms.join")}
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}

          {selectedRoom && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" role="presentation">
              <div
                role="dialog"
                aria-modal="true"
                aria-labelledby="room-code-title"
              >
                <Card className="w-full max-w-sm space-y-3">
                  <h2 id="room-code-title" className="font-semibold">
                    {t("rooms.enterCode", { room: selectedRoom.name ?? t("rooms.room") })}
                  </h2>
                  <Input
                    autoFocus
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase())}
                    onKeyDown={(e) => { if (e.key === "Enter") void join(); }}
                    placeholder={t("rooms.inviteCode")}
                    aria-label={t("rooms.inviteCode")}
                    maxLength={20}
                  />
                  {error && <p className="text-sm text-danger">{error}</p>}
                  <div className="flex justify-end gap-2">
                    <Button variant="ghost" onClick={() => setSelectedRoom(null)} disabled={busy}>
                      {t("common.cancel")}
                    </Button>
                    <Button onClick={() => void join()} disabled={busy || code.trim().length < 4}>
                      {t("rooms.joinRoom")}
                    </Button>
                  </div>
                </Card>
              </div>
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
