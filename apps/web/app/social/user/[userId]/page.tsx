"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { setCallDirection, setCallPartner } from "@/lib/callPartner";
import { useT } from "@/lib/i18n";
import { Video } from "lucide-react";

interface Profile {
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
  memberSince?: string;
  userId: string;
}

export default function UserProfilePage({ params }: { params: Promise<{ userId: string }> }) {
  const { userId } = use(params);
  const router = useRouter();
  const { t } = useT();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState("");
  const [blocked, setBlocked] = useState(false);
  const [calling, setCalling] = useState(false);
  const [callError, setCallError] = useState("");

  useEffect(() => {
    api.get<{ profile: Profile }>(`/profiles/${userId}`)
      .then((d) => setProfile(d.profile))
      .catch((e) => setError(e instanceof ApiError ? e.message : t("profile.notFound")));
  }, [userId]);

  async function block() {
    await api.post("/blocks", { userId });
    setBlocked(true);
  }

  async function call() {
    setCalling(true);
    setCallError("");
    try {
      const { sessionId } = await api.post<{ sessionId: string }>("/calls/direct", { userId });
      setCallPartner(userId, profile?.displayName ?? profile?.username ?? t("common.partner"));
      setCallDirection("outgoing");
      router.push(`/social/call/${sessionId}`);
    } catch (e) {
      setCallError(e instanceof ApiError ? e.message : t("profile.callFailed"));
      setCalling(false);
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="safe-y mx-auto max-w-lg px-4 py-8 sm:py-10">
          {error && <Card><p className="text-danger">{error}</p></Card>}
          {profile && (
            <Card className="overflow-hidden !p-0">
              <div className="relative aspect-[4/3] w-full">
                <Avatar src={profile.avatarUrl} name={profile.displayName} className="photo-grade h-full w-full" />
                <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/85 via-black/30 to-transparent" />
                <div className="absolute bottom-4 left-5">
                  <h1 className="font-display text-3xl font-semibold text-white drop-shadow">
                    {profile.displayName}
                    {profile.age ? <span className="ml-2 font-sans text-xl font-normal text-white/70">{profile.age}</span> : null}
                  </h1>
                  <p className="text-sm text-white/60">@{profile.username}</p>
                </div>
                <span
                  className={`absolute right-4 top-4 flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] ring-1 backdrop-blur-md ${
                    profile.inCall
                      ? "bg-primary/20 text-primary-light ring-primary-light/30"
                      : profile.online
                        ? "bg-online/15 text-online ring-online/30"
                        : "bg-white/10 text-white/55 ring-white/15"
                  }`}
                >
                  <span className={`h-1.5 w-1.5 rounded-full ${profile.online && !profile.inCall ? "presence-dot bg-online" : profile.inCall ? "animate-pulse bg-primary-light" : "bg-white/40"}`} />
                  {profile.inCall ? t("common.inCall") : profile.online ? t("common.online") : t("common.offline")}
                </span>
              </div>
              <div className="space-y-4 p-5 sm:p-6">
                {profile.bio && <p className="text-text-dim">{profile.bio}</p>}
                <div className="flex flex-wrap gap-2 text-sm text-text-dim">
                  {profile.country && <span className="rounded-full bg-surface-2 px-3 py-1 ring-1 ring-border">{profile.country}</span>}
                  {profile.gender && <span className="rounded-full bg-surface-2 px-3 py-1 capitalize ring-1 ring-border">{profile.gender.toLowerCase()}</span>}
                  {profile.languages?.map((l) => <span key={l} className="rounded-full bg-surface-2 px-3 py-1 ring-1 ring-border">{l}</span>)}
                </div>
                <div className="flex flex-wrap gap-3 pt-2">
                  <Button onClick={() => void call()} disabled={calling || blocked || !!profile.inCall}>
                    <span className="flex items-center gap-2">
                      <Video size={16} /> {calling ? t("profile.calling") : profile.inCall ? t("common.inCall") : t("profile.callNow")}
                    </span>
                  </Button>
                  <Button variant="secondary" onClick={() => router.back()}>{t("profile.back")}</Button>
                  <Button variant="danger" onClick={() => void block()} disabled={blocked}>
                    {blocked ? t("profile.blocked") : t("profile.block")}
                  </Button>
                </div>
                {callError && <p className="text-sm text-danger">{callError}</p>}
              </div>
            </Card>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
