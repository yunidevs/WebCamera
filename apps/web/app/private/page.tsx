"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthGuard, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";

interface Creator {
  id: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  country?: string | null;
  languages?: string[];
  rateTier: string;
  rateCreditsPerMinute: number;
  isAvailable: boolean;
}

export default function PrivateDiscovery() {
  const user = useAuth((s) => s.user);
  const verified = user?.verification?.status === "VERIFIED" && user?.verification?.ageVerified;
  const [creators, setCreators] = useState<Creator[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!verified) { setLoading(false); return; }
    api.get<{ items: Creator[] }>("/creators?pageSize=24")
      .then((d) => setCreators(d.items))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Failed to load"))
      .finally(() => setLoading(false));
  }, [verified]);

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <div className="mb-8 flex items-center justify-between">
            <div>
              <h1 className="text-2xl font-bold">VYNK Private</h1>
              <p className="text-text-dim">Verified creators · pay per minute</p>
            </div>
            <Link href="/private/requests" className="rounded-lg border border-border px-4 py-2 text-sm hover:bg-surface-2">
              My requests
            </Link>
          </div>

          {!verified ? (
            <Card className="max-w-lg">
              <h2 className="text-lg font-semibold">Age verification required</h2>
              <p className="mt-2 text-sm text-text-dim">
                VYNK Private is restricted to verified adults. Submit your verification to continue.
              </p>
              <Link href="/settings?tab=verification" className="mt-4 inline-block rounded-lg bg-primary px-4 py-2 text-sm text-white hover:bg-primary-light">
                Go to verification
              </Link>
            </Card>
          ) : loading ? (
            <p className="text-text-dim">Loading…</p>
          ) : error ? (
            <Card><p className="text-danger">{error}</p></Card>
          ) : creators.length === 0 ? (
            <Card><p className="text-text-dim">No creators online right now.</p></Card>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {creators.map((c) => (
                <Link key={c.id} href={`/private/creators/${c.id}`} className="block">
                  <Card className="h-full transition hover:border-primary">
                    <div className="flex items-center gap-3">
                      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/20 font-bold text-primary-light">
                        {c.displayName?.[0]?.toUpperCase()}
                      </div>
                      <div>
                        <p className="font-semibold">{c.displayName}</p>
                        <p className="text-xs text-text-dim">{c.rateTier} · {c.rateCreditsPerMinute} credits/min</p>
                      </div>
                    </div>
                    {c.bio && <p className="mt-3 line-clamp-2 text-sm text-text-dim">{c.bio}</p>}
                  </Card>
                </Link>
              ))}
            </div>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
