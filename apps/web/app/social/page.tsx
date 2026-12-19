"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/stores/auth";
import { api, ApiError } from "@/lib/api";
import { setCallPartner } from "@/lib/callPartner";
import { Search, Video, User as UserIcon } from "lucide-react";

interface DiscoveryProfile {
  userId: string;
  username: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  country?: string | null;
  languages?: string[];
  age?: number | null;
  gender?: string | null;
  online?: boolean;
  inCall?: boolean;
}

function PresenceDot({ online, inCall }: { online?: boolean; inCall?: boolean }) {
  if (inCall) {
    return (
      <span className="flex items-center gap-1.5 rounded-full bg-black/50 px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-amber-300 backdrop-blur">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-amber-400" />
        In call
      </span>
    );
  }
  return (
    <span
      className={`flex items-center gap-1.5 rounded-full px-2 py-1 text-[10px] font-semibold uppercase tracking-wider backdrop-blur ${
        online ? "bg-black/50 text-emerald-300" : "bg-black/50 text-white/50"
      }`}
    >
      <span className={`h-1.5 w-1.5 rounded-full ${online ? "animate-pulse bg-emerald-400" : "bg-white/40"}`} />
      {online ? "Online" : "Offline"}
    </span>
  );
}

function DiscoveryCard({ p, onCall }: { p: DiscoveryProfile; onCall: (p: DiscoveryProfile) => void }) {
  const router = useRouter();
  const [calling, setCalling] = useState(false);

  return (
    <div className="group relative aspect-[3/4] overflow-hidden rounded-3xl bg-surface ring-1 ring-white/10 transition-all duration-300 hover:ring-primary/50 hover:shadow-[0_20px_60px_-15px_rgba(194,69,124,0.4)]">
      <Avatar src={p.avatarUrl} name={p.displayName} className="absolute inset-0 h-full w-full transition-transform duration-500 group-hover:scale-105" />
      {/* top presence */}
      <div className="absolute left-3 top-3">
        <PresenceDot online={p.online} inCall={p.inCall} />
      </div>
      {/* bottom gradient + info */}
      <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 via-black/50 to-transparent p-4 pt-16">
        <h3 className="font-display text-xl font-semibold text-white">
          {p.displayName}
          {p.age ? <span className="ml-1.5 font-body text-base font-normal text-white/70">{p.age}</span> : null}
        </h3>
        {p.bio && <p className="mt-0.5 line-clamp-1 text-xs text-white/60">{p.bio}</p>}
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => {
              setCalling(true);
              onCall(p);
            }}
            disabled={calling || p.inCall}
            className="flex flex-1 items-center justify-center gap-2 rounded-full bg-gradient-to-r from-primary to-accent px-4 py-2.5 text-sm font-semibold text-white shadow-lg shadow-primary/30 transition hover:brightness-110 active:scale-95 disabled:opacity-50"
          >
            <Video size={16} />
            {p.inCall ? "In call" : calling ? "Calling…" : "Call"}
          </button>
          <button
            onClick={() => router.push(`/social/user/${p.userId}`)}
            aria-label="View profile"
            className="flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/30 text-white backdrop-blur transition hover:bg-white/15"
          >
            <UserIcon size={16} />
          </button>
        </div>
      </div>
    </div>
  );
}

function SkeletonCard() {
  return <div className="aspect-[3/4] animate-pulse rounded-3xl bg-surface ring-1 ring-white/5" />;
}

export default function SocialHome() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const [profiles, setProfiles] = useState<DiscoveryProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [callingId, setCallingId] = useState<string | null>(null);
  const [callError, setCallError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const load = useCallback(() => {
    api
      .get<{ items: DiscoveryProfile[] }>("/profiles?pageSize=60")
      .then((d) => setProfiles(d.items.filter((p) => p.userId !== user?.id)))
      .catch(() => {});
  }, [user?.id]);

  useEffect(() => {
    setLoading(true);
    load();
    const t = setTimeout(() => setLoading(false), 400);
    pollRef.current = setInterval(load, 15000);
    return () => {
      clearTimeout(t);
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [load]);

  const filtered = query.trim()
    ? profiles.filter(
        (p) =>
          p.displayName.toLowerCase().includes(query.toLowerCase()) ||
          p.username.toLowerCase().includes(query.toLowerCase()),
      )
    : profiles;

  const onlineCount = profiles.filter((p) => p.online && !p.inCall).length;

  async function startCall(p: DiscoveryProfile) {
    setCallingId(p.userId);
    setCallError("");
    try {
      const { sessionId } = await api.post<{ sessionId: string }>("/calls/direct", { userId: p.userId });
      setCallPartner(p.userId, p.displayName || p.username);
      router.push(`/social/call/${sessionId}`);
    } catch (e) {
      setCallError(e instanceof ApiError ? e.message : "Could not start the call");
      setCallingId(null);
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-7xl px-4 pb-16 pt-6 sm:px-6">
          {/* header */}
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
                Discover
              </h1>
              <p className="mt-1 text-sm text-text-dim">
                {onlineCount > 0 ? `${onlineCount} online now` : "People near you"}
              </p>
            </div>
            {/* search */}
            <div className="relative w-full sm:max-w-xs">
              <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-dim" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Search by name…"
                className="w-full rounded-full border border-border bg-surface py-2.5 pl-10 pr-4 text-sm outline-none transition focus:border-primary"
              />
            </div>
          </div>

          {callError && (
            <p className="mb-4 rounded-xl border border-danger/30 bg-danger/10 px-4 py-2 text-sm text-danger">
              {callError}
            </p>
          )}

          {loading ? (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              {Array.from({ length: 10 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-3xl border border-border bg-surface px-6 py-16 text-center">
              <p className="font-display text-xl">No one here yet</p>
              <p className="mt-1 text-sm text-text-dim">
                {query ? "Try a different name." : "Be the first to join — share your profile so others can find you."}
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5">
              {filtered.map((p) => (
                <DiscoveryCard key={p.userId} p={p} onCall={(x) => void startCall(x)} />
              ))}
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
