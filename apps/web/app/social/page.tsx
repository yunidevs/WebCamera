"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { useAuth } from "@/stores/auth";
import { api } from "@/lib/api";

interface Profile {
  userId: string;
  username: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  country?: string | null;
  languages?: string[];
}

export default function SocialHome() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    api.get<{ items: Profile[] }>("/profiles?pageSize=24")
      .then((d) => setProfiles(d.items.filter((p) => p.userId !== user?.id)))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [user?.id]);

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <div className="mb-8 flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold">Discover people</h1>
              <p className="text-text-dim">Browse profiles or jump into a random call.</p>
            </div>
            <Link
              href="/social/match"
              className="rounded-xl bg-gradient-to-r from-primary to-accent px-6 py-3 font-semibold text-white hover:opacity-90"
            >
              Start matching
            </Link>
          </div>

          {loading ? (
            <p className="text-text-dim">Loading…</p>
          ) : profiles.length === 0 ? (
            <p className="text-text-dim">No public profiles yet — be the first!</p>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {profiles.map((p) => (
                <div key={p.userId} className="rounded-2xl border border-border bg-surface p-5">
                  <div className="flex items-center gap-3">
                    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20 text-lg font-bold text-primary-light">
                      {p.displayName?.[0]?.toUpperCase() ?? "?"}
                    </div>
                    <div>
                      <p className="font-semibold">{p.displayName}</p>
                      <p className="text-sm text-text-dim">@{p.username}</p>
                    </div>
                  </div>
                  {p.bio && <p className="mt-3 line-clamp-2 text-sm text-text-dim">{p.bio}</p>}
                  <div className="mt-3 flex gap-2 text-xs text-text-dim">
                    {p.country && <span>{p.country}</span>}
                    {p.languages?.slice(0, 3).map((l) => <span key={l} className="rounded bg-surface-2 px-1.5 py-0.5">{l}</span>)}
                  </div>
                  <button
                    onClick={() => router.push(`/social/user/${p.userId}`)}
                    className="mt-4 w-full rounded-lg border border-border py-2 text-sm hover:bg-surface-2"
                  >
                    View profile
                  </button>
                </div>
              ))}
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
