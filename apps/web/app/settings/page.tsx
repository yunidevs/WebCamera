"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGuard, Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar, AVATAR_PRESETS, avatarSrc } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useNetStore, type NetOverride } from "@/lib/network";
import { Camera, Check } from "lucide-react";

function SettingsInner() {
  const params = useSearchParams();
  const user = useAuth((s) => s.user);
  const fetchMe = useAuth((s) => s.fetchMe);
  const [tab, setTab] = useState(params.get("tab") ?? "profile");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // profile state
  const [displayName, setDisplayName] = useState("");
  const [username, setUsername] = useState("");
  const [bio, setBio] = useState("");
  const [country, setCountry] = useState("");
  const [languages, setLanguages] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [socialEnabled, setSocialEnabled] = useState(true);
  const [gender, setGender] = useState("MALE");
  const [interestedIn, setInterestedIn] = useState<string[]>(["FEMALE"]);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [avatarPick, setAvatarPick] = useState<string | null>(null);
  const [avatarFile, setAvatarFile] = useState<File | null>(null);
  const [avatarPreview, setAvatarPreview] = useState<string | null>(null);
  const [blocks, setBlocks] = useState<{ userId: string; displayName?: string; username?: string }[]>([]);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.get<{ profile: Record<string, unknown> }>("/profiles/me").then((d) => {
      const p = d.profile as { displayName?: string; username?: string; bio?: string | null; country?: string | null; languages?: string[]; isPublic?: boolean; avatarUrl?: string | null };
      setDisplayName(p.displayName ?? ""); setUsername(p.username ?? ""); setBio(p.bio ?? ""); setCountry(p.country ?? "");
      setLanguages((p.languages ?? []).join(", ")); setIsPublic(p.isPublic ?? true);
      setAvatarUrl(p.avatarUrl ?? null);
      if (user?.gender) setGender(user.gender);
      if (user?.interestedIn?.length) setInterestedIn(user.interestedIn);
    }).catch(() => {});
    api.get<{ preferences: { socialEnabled: boolean } }>("/profiles/preferences").then((d) => {
      setSocialEnabled(d.preferences?.socialEnabled ?? true);
    }).catch(() => {});
    api.get<{ items: typeof blocks }>("/blocks").then((d) => setBlocks(d.items)).catch(() => {});
  }, []);

  function pickAvatarFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (!["image/jpeg", "image/png", "image/webp"].includes(f.type)) {
      setError("Only JPG, PNG or WebP images are allowed.");
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError("Image must be under 5 MB.");
      return;
    }
    setError("");
    setAvatarFile(f);
    setAvatarPreview(URL.createObjectURL(f));
    setAvatarPick(null);
  }

  async function saveAvatar(): Promise<boolean> {
    if (avatarFile) {
      const form = new FormData();
      form.append("avatar", avatarFile);
      const d = await api.upload<{ avatarUrl: string }>("/profiles/avatar", form);
      setAvatarUrl(d.avatarUrl);
    } else if (avatarPick && avatarPick !== avatarUrl) {
      await api.patch("/profiles/me", { avatarUrl: avatarPick });
      setAvatarUrl(avatarPick);
    } else {
      return true; // nothing to save
    }
    setAvatarFile(null); setAvatarPreview(null); setAvatarPick(null);
    return true;
  }

  async function saveProfile() {
    setMsg(""); setError("");
    try {
      await saveAvatar();
      await api.patch("/profiles/me", {
        displayName,
        username: username || undefined,
        bio: bio || undefined,
        country: country || undefined,
        languages: languages.split(",").map((l) => l.trim()).filter(Boolean),
        isPublic,
      });
      await api.patch("/profiles/preferences", { socialEnabled });
      await api.patch("/auth/matching-preferences", { gender, interestedIn });
      setMsg("Saved.");
      await fetchMe();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not save");
    }
  }

  async function unblock(userId: string) {
    await api.delete(`/blocks/${userId}`);
    setBlocks((b) => b.filter((x) => x.userId !== userId));
  }

  const tabs = ["profile", "privacy"];

  const shownAvatar = avatarPreview ?? avatarSrc(avatarPick ?? avatarUrl);

  return (
    <div className="min-h-[100dvh]">
      <Nav />
      <main className="safe-y mx-auto max-w-2xl px-4 py-6 sm:py-8">
        <h1 className="mb-6 font-display text-3xl font-semibold">Settings</h1>
        <div className="mb-5 flex gap-2">
          {tabs.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`inline-flex min-h-11 items-center rounded-full px-5 text-sm capitalize transition ${tab === t ? "bg-primary text-white" : "border border-border text-text-dim hover:text-text"}`}>{t}</button>
          ))}
        </div>
        {msg && <p className="mb-4 text-sm text-success">{msg}</p>}
        {error && <p className="mb-4 text-sm text-danger">{error}</p>}

        {tab === "profile" && (
          <Card className="space-y-6">
            {/* photo */}
            <div className="flex flex-col items-center gap-4 sm:flex-row sm:items-start">
              <div className="relative">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={shownAvatar} alt="Profile" className="h-28 w-28 rounded-full object-cover ring-2 ring-primary/40" />
                <button
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-primary text-white shadow-lg transition hover:bg-primary-light"
                  aria-label="Change photo"
                >
                  <Camera size={15} />
                </button>
              </div>
              <div className="flex-1 text-center sm:text-left">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickAvatarFile} />
                <p className="text-sm font-medium">Profile photo</p>
                <p className="mt-0.5 text-xs text-text-dim">JPG, PNG or WebP, up to 5 MB.</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                  {(["male", "female"] as const).map((k) => (
                    <button
                      key={k}
                      onClick={() => { setAvatarPick(AVATAR_PRESETS[k]); setAvatarFile(null); setAvatarPreview(null); }}
                      className={`relative h-11 w-11 overflow-hidden rounded-full ring-2 transition ${avatarPick === AVATAR_PRESETS[k] ? "ring-primary-light" : "ring-transparent hover:ring-primary/50"}`}
                      title={`Avatar ${k}`}
                    >
                      <Avatar src={AVATAR_PRESETS[k]} name={k} className="h-full w-full" />
                      {avatarPick === AVATAR_PRESETS[k] && (
                        <span className="absolute inset-0 flex items-center justify-center bg-black/40"><Check size={13} className="text-white" /></span>
                      )}
                    </button>
                  ))}
                  <button
                    onClick={() => { setAvatarPick(AVATAR_PRESETS.default); setAvatarFile(null); setAvatarPreview(null); }}
                    className={`relative h-11 w-11 overflow-hidden rounded-full ring-2 transition ${avatarPick === AVATAR_PRESETS.default ? "ring-primary-light" : "ring-transparent hover:ring-primary/50"}`}
                    title="Default avatar"
                  >
                    <Avatar src={AVATAR_PRESETS.default} name="default" className="h-full w-full" />
                  </button>
                </div>
              </div>
            </div>

            <Field label="Display name"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
            <Field label="Username"><Input value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
            <Field label="Bio"><textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="w-full rounded-xl border border-border bg-surface-2 px-4 py-3 text-base" /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Country"><Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></Field>
              <Field label="Languages"><Input value={languages} onChange={(e) => setLanguages(e.target.value)} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field label="I am">
                <select value={gender} onChange={(e) => setGender(e.target.value)} className="w-full rounded-xl border border-border bg-surface-2 px-4 py-3 text-base">
                  <option value="MALE">Man</option>
                  <option value="FEMALE">Woman</option>
                </select>
              </Field>
              <Field label="I want to meet">
                <div className="flex gap-2">
                  {(["MALE", "FEMALE"] as const).map((g) => (
                    <button
                      key={g}
                      type="button"
                      onClick={() => setInterestedIn((prev) => prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g])}
                      className={`flex-1 rounded-xl border px-3 py-2.5 text-sm transition ${interestedIn.includes(g) ? "border-primary-light bg-primary/20 text-text" : "border-border text-text-dim hover:text-text"}`}
                    >
                      {g === "MALE" ? "Men" : "Women"}
                    </button>
                  ))}
                </div>
              </Field>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /> Public profile — visible in Discover</label>
            <Button onClick={() => void saveProfile()}>Save changes</Button>
          </Card>
        )}

        {tab === "privacy" && (
          <div className="space-y-4">
            <Card className="space-y-4">
              <label className="flex items-center justify-between text-sm">
                <span>Appear in VYNK Social discovery</span>
                <input type="checkbox" checked={socialEnabled} onChange={(e) => setSocialEnabled(e.target.checked)} />
              </label>
              <label className="flex items-center justify-between text-sm">
                <span>Public profile</span>
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
              </label>
              <Button variant="secondary" onClick={() => void saveProfile()}>Save privacy</Button>
            </Card>
            <Card className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold">Connection quality</h2>
                <p className="mt-0.5 text-xs text-text-dim">
                  Controls image loading, video quality and call bandwidth. Auto uses your detected connection.
                </p>
              </div>
              <NetModePicker />
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold">Blocked users</h2>
              {blocks.length === 0 ? <p className="text-sm text-text-dim">No blocked users.</p> : (
                <ul className="divide-y divide-border">
                  {blocks.map((b) => (
                    <li key={b.userId} className="flex items-center justify-between py-3">
                      <span>{b.displayName ?? b.username ?? b.userId}</span>
                      <Button variant="ghost" onClick={() => void unblock(b.userId)}>Unblock</Button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>
        )}
      </main>
    </div>
  );
}

const NET_OPTIONS: { value: NetOverride; label: string; hint: string }[] = [
  { value: "auto", label: "Auto", hint: "Detect automatically" },
  { value: "good", label: "Good", hint: "Full quality" },
  { value: "limited", label: "Limited", hint: "Lower image & video quality" },
  { value: "extreme", label: "Data saver", hint: "Minimal bandwidth, audio priority" },
];

function NetModePicker() {
  const override = useNetStore((s) => s.override);
  const detected = useNetStore((s) => s.detected);
  const setOverride = useNetStore((s) => s.setOverride);
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {NET_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => setOverride(o.value)}
          className={`rounded-xl border px-3 py-2.5 text-left transition ${
            override === o.value ? "border-primary-light bg-primary/20" : "border-border hover:border-primary/40"
          }`}
        >
          <span className="block text-sm font-medium">{o.label}</span>
          <span className="mt-0.5 block text-[11px] leading-tight text-text-dim">{o.hint}</span>
        </button>
      ))}
      <p className="col-span-full text-[11px] text-text-dim">
        Detected: {detected === "good" ? "good" : detected === "limited" ? "limited" : "very slow"} connection.
      </p>
    </div>
  );
}

export default function SettingsPage() {
  return <AuthGuard><Suspense><SettingsInner /></Suspense></AuthGuard>;
}
