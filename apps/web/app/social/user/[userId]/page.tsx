"use client";

import { use, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";
import { setCallPartner } from "@/lib/callPartner";

interface Profile {
  username: string;
  displayName: string;
  bio?: string | null;
  avatarUrl?: string | null;
  country?: string | null;
  languages?: string[];
  memberSince?: string;
  userId: string;
}

export default function UserProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = use(params);
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callError, setCallError] = useState("");

  useState(() => {
    api.get<{ profile: Profile }>(`/profiles/${userId}`)
      .then((d) => setProfile(d.profile))
      .catch((e) => setError(e instanceof ApiError ? e.message : "Not found"));
  });

  async function block() {
    await api.post("/blocks", { userId });
    setBlocked(true);
  }

  async function call() {
    setCalling(true);
    setCallError("");
    try {
      const { sessionId } = await api.post<{ sessionId: string }>("/calls/direct", { userId });
      setCallPartner(userId, profile?.displayName ?? profile?.username ?? "Partner");
      router.push(`/social/call/${sessionId}`);
    } catch (e) {
      setCallError(e instanceof ApiError ? e.message : "Call failed");
      setCalling(false);
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-lg px-4 py-12">
          {error && <Card><p className="text-danger">{error}</p></Card>}
          {profile && (
            <Card>
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-primary/20 text-2xl font-bold text-primary-light">
                  {profile.displayName?.[0]?.toUpperCase()}
                </div>
                <div>
                  <h1 className="text-xl font-bold">{profile.displayName}</h1>
                  <p className="text-text-dim">@{profile.username}</p>
                </div>
              </div>
              {profile.bio && <p className="mt-4 text-text-dim">{profile.bio}</p>}
              <div className="mt-4 flex gap-3 text-sm text-text-dim">
                {profile.country && <span>{profile.country}</span>}
                {profile.languages?.map((l) => <span key={l} className="rounded bg-surface-2 px-2 py-0.5">{l}</span>)}
              </div>
              <div className="mt-6 flex gap-3">
                <Button onClick={() => void call()} disabled={calling || blocked}>
                  {calling ? "Calling…" : "Call"}
                </Button>
                <Button variant="secondary" onClick={() => router.back()}>Back</Button>
                <Button variant="danger" onClick={() => void block()} disabled={blocked}>
                  {blocked ? "Blocked" : "Block user"}
                </Button>
              </div>
              {callError && <p className="mt-3 text-sm text-danger">{callError}</p>}
            </Card>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
