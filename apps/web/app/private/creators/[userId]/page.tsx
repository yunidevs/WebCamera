"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";

interface Creator {
  id: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  username?: string;
  country?: string | null;
  languages?: string[];
  rateTier: string;
  rateCreditsPerMinute: number;
  availability: { dayOfWeek: number; startMinute: number; endMinute: number; timezone: string }[];
}

const DURATIONS = [5, 10, 15, 30, 60];

export default function CreatorPage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = use(params);
  const router = useRouter();
  const [creator, setCreator] = useState<Creator | null>(null);
  const [error, setError] = useState("");
  const [duration, setDuration] = useState(10);
  const [message, setMessage] = useState("");
  const [sending, setSending] = useState(false);

  useEffect(() => {
    api.get<{ creator: Creator }>(`/creators/${userId}`)
      .then((d) => setCreator(d.creator))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Not found"));
  }, [userId]);

  async function request() {
    if (!creator) return;
    setSending(true);
    try {
      const { request } = await api.post<{ request: { id: string } }>("/private-sessions/requests", {
        creatorId: creator.id,
        durationMinutes: duration,
        message: message || undefined,
      });
      router.push("/private/requests");
      void request;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Request failed");
    } finally {
      setSending(false);
    }
  }

  if (error) return <AuthGuard><div className="min-h-screen"><Nav /><main className="mx-auto max-w-lg px-4 py-12"><Card><p className="text-danger">{error}</p></Card></main></div></AuthGuard>;
  if (!creator) return <AuthGuard><div className="min-h-screen"><Nav /><main className="p-12 text-text-dim">Loading…</main></div></AuthGuard>;

  const total = creator.rateCreditsPerMinute * duration;

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-lg px-4 py-12">
          <Card>
            <div className="flex items-center gap-4">
              <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/20 text-2xl font-bold text-primary-light">
                {creator.displayName?.[0]?.toUpperCase()}
              </div>
              <div>
                <h1 className="text-xl font-bold">{creator.displayName}</h1>
                <p className="text-text-dim">@{creator.username}</p>
              </div>
            </div>
            {creator.bio && <p className="mt-4 text-text-dim">{creator.bio}</p>}
            <div className="mt-4 flex gap-3 text-sm text-text-dim">
              {creator.country && <span>{creator.country}</span>}
              {creator.languages?.map((l) => <span key={l} className="rounded bg-surface-2 px-2 py-0.5">{l}</span>)}
            </div>
            <div className="mt-6 rounded-xl border border-border bg-surface-2 p-4">
              <p className="text-sm text-text-dim">Rate</p>
              <p className="text-lg font-semibold">{creator.rateCreditsPerMinute} credits/min · {creator.rateTier}</p>
            </div>
            <div className="mt-6 space-y-4">
              <Field label="Duration">
                <div className="flex flex-wrap gap-2">
                  {DURATIONS.map((d) => (
                    <button
                      key={d}
                      onClick={() => setDuration(d)}
                      className={`rounded-lg px-4 py-2 text-sm ${duration === d ? "bg-primary text-white" : "border border-border hover:bg-surface-2"}`}
                    >
                      {d} min
                    </button>
                  ))}
                </div>
              </Field>
              <Field label="Message (optional)">
                <Input value={message} onChange={(e) => setMessage(e.target.value)} placeholder="Say hi…" />
              </Field>
              <div className="flex items-center justify-between rounded-xl border border-border p-4">
                <div>
                  <p className="text-sm text-text-dim">Total</p>
                  <p className="text-xl font-bold">{total} credits</p>
                </div>
                <Button onClick={() => void request()} disabled={sending}>
                  {sending ? "Sending…" : "Request session"}
                </Button>
              </div>
            </div>
          </Card>
        </main>
      </div>
    </AuthGuard>
  );
}
