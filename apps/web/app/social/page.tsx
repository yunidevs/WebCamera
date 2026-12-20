"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { useAuth } from "@/stores/auth";
import { api, ApiError } from "@/lib/api";
import { setCallPartner } from "@/lib/callPartner";
import { useNetStore } from "@/lib/network";
import { useT } from "@/lib/i18n";
import { Search, Video, User as UserIcon, MapPin } from "lucide-react";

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
  const { t } = useT();
  if (inCall) {
    return (
      <span className="flex items-center gap-1.5 rounded-full border border-primary-light/30 bg-bg/80 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-primary-light backdrop-blur-sm">
        <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-primary-light" />
        {t("common.inCall")}
      </span>
    );
  }
  return (
    <span
      className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] backdrop-blur-md ${
        online
          ? "border-online/25 bg-bg/80 text-online"
          : "border-white/10 bg-black/45 text-white/55"
      }`}
    >
      <span
        className={`h-1.5 w-1.5 rounded-full ${
          online ? "presence-dot bg-online" : "bg-white/35"
        }`}
      />
      {online ? t("common.online") : t("common.offline")}
    </span>
  );
}

function DiscoveryCard({ p, onCall }: { p: DiscoveryProfile; onCall: (p: DiscoveryProfile) => void }) {
  const router = useRouter();
  const { t } = useT();
  const [calling, setCalling] = useState(false);

  return (
    <article className="group relative aspect-[3/4] overflow-hidden rounded-[var(--radius-card)] bg-surface ring-1 ring-border transition-all duration-300 ease-out hover:ring-primary-light/40 hover:shadow-[var(--shadow-lift)]">
      <Avatar
        src={p.avatarUrl}
        name={p.displayName}
        className="photo-grade absolute inset-0 h-full w-full transition-transform duration-[700ms] ease-out group-hover:scale-[1.05]"
      />
      {/* legibility scrim — strongest at the bottom, never over the face */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[62%] bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

      {/* top row: presence + country */}
      <div className="absolute inset-x-0 top-0 flex items-start justify-between p-4">
        <PresenceDot online={p.online} inCall={p.inCall} />
        {p.country && (
          <span className="flex items-center gap-1 rounded-full border border-white/10 bg-black/45 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-white/70 backdrop-blur-md">
            <MapPin size={10} />
            {p.country}
          </span>
        )}
      </div>

      {/* identity + actions */}
      <div className="absolute inset-x-0 bottom-0 p-4">
        <h3 className="font-display truncate text-xl font-medium leading-tight text-white sm:text-2xl">
          {p.displayName}
          {p.age ? (
            <span className="ml-2 font-sans text-sm font-normal text-white/60">{p.age}</span>
          ) : null}
        </h3>
        {p.bio && (
          <p className="mt-1 line-clamp-1 text-xs leading-relaxed text-white/60">{p.bio}</p>
        )}
        <div className="mt-3 flex items-center gap-2">
          <button
            onClick={() => {
              setCalling(true);
              onCall(p);
            }}
            disabled={calling || p.inCall}
            className="focus-ring flex min-h-11 flex-1 items-center justify-center gap-2 rounded-full bg-white/12 px-4 text-[13px] font-semibold text-white backdrop-blur-md ring-1 ring-white/20 transition-all duration-200 hover:bg-primary-strong hover:ring-primary-strong active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 sm:text-sm"
          >
            <Video size={15} />
            {p.inCall ? t("common.inCall") : calling ? t("social.calling") : t("social.call")}
          </button>
          <button
            onClick={() => router.push(`/social/user/${p.userId}`)}
            aria-label={t("social.viewProfile")}
            className="focus-ring flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white/12 text-white ring-1 ring-white/20 backdrop-blur-md transition-all duration-200 hover:bg-white/25 active:scale-95"
          >
            <UserIcon size={16} />
          </button>
        </div>
      </div>
    </article>
  );
}

function SkeletonCard() {
  return <div className="aspect-[3/4] animate-pulse rounded-[var(--radius-card)] bg-surface ring-1 ring-border" />;
}

const GRID = "grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4 xl:grid-cols-5";

const PAGE_SIZE = 24;

export default function SocialHome() {
  const router = useRouter();
  const { t } = useT();
  const user = useAuth((s) => s.user);
  const netMode = useNetStore((s) => s.mode);
  const [profiles, setProfiles] = useState<DiscoveryProfile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const pageRef = useRef(1);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const fetchingRef = useRef(false);
  const [query, setQuery] = useState("");
  const [gender, setGender] = useState<"ALL" | "FEMALE" | "MALE">("ALL");
  const [onlineOnly, setOnlineOnly] = useState(false);
  const [country, setCountry] = useState("");
  const [ageMin, setAgeMin] = useState("");
  const [ageMax, setAgeMax] = useState("");
  const [callError, setCallError] = useState("");
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchPage = useCallback(async (p: number) => {
    const params = new URLSearchParams({ page: String(p), pageSize: String(PAGE_SIZE), gender, online: onlineOnly ? "ONLINE" : "ALL" });
    if (country.trim()) params.set("country", country.trim().toUpperCase());
    if (ageMin) params.set("ageMin", ageMin);
    if (ageMax) params.set("ageMax", ageMax);
    if (query.trim()) params.set("q", query.trim());
    return api.get<{ items: DiscoveryProfile[]; total: number; page: number; pageSize: number }>(
      `/profiles?${params.toString()}`
    );
  }, [ageMax, ageMin, country, gender, onlineOnly, query]);

  // Initial load + reset when user changes
  useEffect(() => {
    let alive = true;
    setLoading(true);
    setProfiles([]);
    setHasMore(true);
    pageRef.current = 1;
    fetchingRef.current = false;
    fetchPage(1)
      .then((d) => {
        if (!alive) return;
        const items = d.items.filter((p) => p.userId !== user?.id);
        setProfiles(items);
        pageRef.current = 2;
        setHasMore(d.total > PAGE_SIZE);
      })
      .catch(() => {})
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [fetchPage, user?.id]);

  // Infinite scroll: fetch next page when the sentinel enters the viewport
  const loadMore = useCallback(async () => {
    if (fetchingRef.current || !hasMore) return;
    fetchingRef.current = true;
    setLoadingMore(true);
    try {
      const p = pageRef.current;
      const d = await fetchPage(p);
      const fresh = d.items.filter((x) => x.userId !== user?.id);
      setProfiles((prev) => {
        const seen = new Set(prev.map((x) => x.userId));
        return [...prev, ...fresh.filter((x) => !seen.has(x.userId))];
      });
      pageRef.current = p + 1;
      setHasMore(p * PAGE_SIZE < d.total);
    } catch { /* keep hasMore; user can scroll again */ }
    finally {
      fetchingRef.current = false;
      setLoadingMore(false);
    }
  }, [fetchPage, hasMore, user?.id]);

  useEffect(() => {
    const el = sentinelRef.current;
    if (!el || !hasMore) return;
    const io = new IntersectionObserver((entries) => {
      if (entries[0]?.isIntersecting) void loadMore();
    }, { rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [hasMore, loadMore]);

  // Presence refresh: poll only the first page and merge in place.
  // Interval adapts to the network mode (data-saver friendly).
  useEffect(() => {
    const interval = netMode === "extreme" ? 120_000 : netMode === "limited" ? 45_000 : 15_000;
    const tick = () => {
      if (document.visibilityState !== "visible") return;
      fetchPage(1)
        .then((d) => {
          const fresh = new Map(d.items.map((x) => [x.userId, x]));
          setProfiles((prev) => prev.map((p) => fresh.get(p.userId) ?? p));
        })
        .catch(() => {});
    };
    pollRef.current = setInterval(tick, interval);
    return () => { if (pollRef.current) clearInterval(pollRef.current); };
  }, [fetchPage, netMode]);

  const filtered = query.trim()
    ? profiles.filter(
        (p) =>
          p.displayName.toLowerCase().includes(query.toLowerCase()) ||
          p.username.toLowerCase().includes(query.toLowerCase()),
      )
    : profiles;

  const onlineCount = profiles.filter((p) => p.online && !p.inCall).length;

  async function startCall(p: DiscoveryProfile) {
    setCallError("");
    try {
      const { sessionId } = await api.post<{ sessionId: string }>("/calls/direct", { userId: p.userId });
      setCallPartner(p.userId, p.displayName || p.username);
      router.push(`/social/call/${sessionId}`);
    } catch (e) {
      setCallError(e instanceof ApiError ? e.message : t("social.couldNotCall"));
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-7xl px-4 pb-24 pt-6 sm:px-6 sm:pt-8">
          {/* header */}
          <div className="mb-6 flex flex-col gap-4 sm:mb-8 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <div className="flex items-center gap-3">
                <h1 className="font-display text-4xl font-medium tracking-tight sm:text-5xl">
                  {t("social.title")}
                </h1>
                {onlineCount > 0 && (
                  <span className="mt-1 flex items-center gap-1.5 rounded-full border border-online/25 bg-online/10 px-3 py-1 text-xs font-semibold text-online">
                    <span className="presence-dot h-1.5 w-1.5 rounded-full bg-online" />
                    {onlineCount}
                  </span>
                )}
              </div>
              <p className="mt-2 text-sm text-text-dim">
                {onlineCount > 0 ? t("social.onlineNow", { count: onlineCount }) : t("social.peopleNear")}
              </p>
            </div>
            {/* search */}
            <div className="relative w-full sm:max-w-xs">
              <Search size={16} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-faint" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t("social.searchPlaceholder")}
                className="focus-ring w-full rounded-full border border-border bg-surface py-3 pl-11 pr-4 text-base text-text transition-colors placeholder:text-text-faint hover:border-border-strong focus:border-primary-light/60"
              />
            </div>
          </div>

          <div className="mb-6 flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-surface/70 p-3">
            {([
              ["ALL", "Todos"],
              ["FEMALE", "Solo mujeres"],
              ["MALE", "Solo hombres"],
            ] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                onClick={() => setGender(value)}
                className={`focus-ring min-h-10 rounded-full px-4 text-sm font-semibold transition ${
                  gender === value
                    ? "bg-primary-strong text-white shadow-[0_0_22px_rgba(45,212,191,.18)]"
                    : "border border-border bg-bg/40 text-text-dim hover:text-text"
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => setOnlineOnly((v) => !v)}
              className={`focus-ring ml-auto min-h-10 rounded-full px-4 text-sm font-semibold transition ${
                onlineOnly ? "border border-online/30 bg-online/10 text-online" : "border border-border text-text-dim"
              }`}
            >
              Conectados
            </button>
            <input
              value={country}
              onChange={(e) => setCountry(e.target.value.replace(/[^a-zA-Z]/g, "").slice(0, 2))}
              placeholder="País"
              aria-label="País ISO"
              className="focus-ring h-10 w-20 rounded-full border border-border bg-bg/40 px-3 text-center text-sm uppercase"
            />
            <input
              type="number"
              min={18}
              max={120}
              value={ageMin}
              onChange={(e) => setAgeMin(e.target.value)}
              placeholder="Edad mín."
              aria-label="Edad mínima"
              className="focus-ring h-10 w-24 rounded-full border border-border bg-bg/40 px-3 text-sm"
            />
            <input
              type="number"
              min={18}
              max={120}
              value={ageMax}
              onChange={(e) => setAgeMax(e.target.value)}
              placeholder="Edad máx."
              aria-label="Edad máxima"
              className="focus-ring h-10 w-24 rounded-full border border-border bg-bg/40 px-3 text-sm"
            />
          </div>

          {callError && (
            <p className="mb-4 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-2.5 text-sm text-red-300">
              {callError}
            </p>
          )}

          {loading ? (
            <div className={`${GRID} gap-3`}>
              {Array.from({ length: 10 }).map((_, i) => (
                <SkeletonCard key={i} />
              ))}
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-[var(--radius-card)] border border-border bg-surface px-6 py-20 text-center shadow-[var(--shadow-card)]">
              <p className="font-display text-2xl">{t("social.noOneYet")}</p>
              <p className="mt-2 text-sm text-text-dim">
                {query ? t("social.tryOtherName") : t("social.beFirst")}
              </p>
            </div>
          ) : (
            <div className={`${GRID} gap-3`}>
              {filtered.map((p, i) => (
                <div key={p.userId} className="rise-in" style={{ animationDelay: `${Math.min(i, 11) * 40}ms` }}>
                  <DiscoveryCard p={p} onCall={(x) => void startCall(x)} />
                </div>
              ))}
            </div>
          )}

          {/* infinite-scroll sentinel + manual fallback */}
          {!loading && filtered.length > 0 && hasMore && (
            <div ref={sentinelRef} className="mt-8 flex justify-center">
              <button
                onClick={() => void loadMore()}
                disabled={loadingMore}
                className="focus-ring min-h-11 rounded-full border border-border bg-surface px-7 text-sm font-medium text-text-dim transition hover:border-border-strong hover:text-text disabled:opacity-50"
              >
                {loadingMore ? t("common.loading") : t("common.loadMore")}
              </button>
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
