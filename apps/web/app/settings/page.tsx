"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGuard, Button, Card, Field, Input, Textarea } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { Avatar, AVATAR_PRESETS, avatarSrc } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useNetStore, type NetOverride } from "@/lib/network";
import { useT, useLocaleStore, type Locale, type TranslationKey } from "@/lib/i18n";
import { Camera, Check } from "lucide-react";

function SettingsInner() {
  const params = useSearchParams();
  const { t } = useT();
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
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
      setError(t("onb.onlyImages"));
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError(t("onb.imageTooBig"));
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
      setMsg(t("common.saved"));
      await fetchMe();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("settings.couldNotSave"));
    }
  }

  async function unblock(userId: string) {
    await api.delete(`/blocks/${userId}`);
    setBlocks((b) => b.filter((x) => x.userId !== userId));
  }

  const tabs: { id: string; key: TranslationKey }[] = [
    { id: "profile", key: "settings.tabProfile" },
    { id: "privacy", key: "settings.tabPrivacy" },
  ];

  const shownAvatar = avatarPreview ?? avatarSrc(avatarPick ?? avatarUrl);

  return (
    <div className="min-h-[100dvh]">
      <Nav />
      <main className="safe-y mx-auto max-w-2xl px-4 py-6 sm:py-8">
        <h1 className="mb-6 font-display text-4xl font-medium tracking-tight">{t("settings.title")}</h1>
        <div className="mb-6 inline-flex rounded-full border border-border bg-surface-2 p-1">
          {tabs.map(({ id, key }) => (
            <button
              key={id}
              onClick={() => setTab(id)}
              aria-pressed={tab === id}
              className={`focus-ring min-h-10 rounded-full px-5 text-sm font-medium transition-all duration-200 ${
                tab === id ? "bg-surface-3 text-text shadow-sm" : "text-text-dim hover:text-text"
              }`}
            >
              {t(key)}
            </button>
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
                <img src={shownAvatar} alt={t("settings.profilePhoto")} className="h-28 w-28 rounded-full object-cover ring-2 ring-primary-light/50" />
                <button
                  onClick={() => fileRef.current?.click()}
                  className="absolute -bottom-1 -right-1 flex h-9 w-9 items-center justify-center rounded-full bg-primary text-white shadow-lg transition hover:bg-primary-light"
                  aria-label={t("settings.changePhoto")}
                >
                  <Camera size={15} />
                </button>
              </div>
              <div className="flex-1 text-center sm:text-left">
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickAvatarFile} />
                <p className="text-sm font-medium">{t("settings.profilePhoto")}</p>
                <p className="mt-0.5 text-xs text-text-dim">{t("settings.photoHint")}</p>
                <div className="mt-3 flex flex-wrap justify-center gap-2 sm:justify-start">
                  {(["male", "female"] as const).map((k) => (
                    <button
                      key={k}
                      onClick={() => { setAvatarPick(AVATAR_PRESETS[k]); setAvatarFile(null); setAvatarPreview(null); }}
                      className={`relative h-11 w-11 overflow-hidden rounded-full ring-2 transition ${avatarPick === AVATAR_PRESETS[k] ? "ring-primary-light" : "ring-transparent hover:ring-primary/50"}`}
                      title={`${t("settings.avatar")} ${k}`}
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
                    title={t("settings.defaultAvatar")}
                  >
                    <Avatar src={AVATAR_PRESETS.default} name="default" className="h-full w-full" />
                  </button>
                </div>
              </div>
            </div>

            <Field label={t("settings.displayName")}><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
            <Field label={t("settings.username")}><Input value={username} onChange={(e) => setUsername(e.target.value)} /></Field>
            <Field label={t("settings.bio")}><Textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} /></Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label={t("settings.country")}><Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></Field>
              <Field label={t("settings.languages")}><Input value={languages} onChange={(e) => setLanguages(e.target.value)} /></Field>
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label={t("settings.iAm")}>
                <select value={gender} onChange={(e) => setGender(e.target.value)} className="focus-ring w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-base transition-colors hover:border-border-strong focus:border-primary-light/70">
                  <option value="MALE">{t("onb.man")}</option>
                  <option value="FEMALE">{t("onb.woman")}</option>
                </select>
              </Field>
              <div className="sm:col-span-2">
                <Field label={t("settings.wantToMeet")}>
                  <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("settings.wantToMeet")}>
                    {(["MALE", "FEMALE"] as const).map((g) => {
                      const active = interestedIn.includes(g);
                      return (
                        <button
                          key={g}
                          type="button"
                          onClick={() => setInterestedIn((prev) => prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g])}
                          aria-pressed={active}
                          className={`focus-ring flex min-h-12 items-center justify-center gap-2 rounded-2xl border px-3 text-sm font-semibold transition ${
                            active
                              ? "border-primary-light/60 bg-primary-soft text-text shadow-[var(--shadow-glow-primary)]"
                              : "border-border text-text-dim hover:border-border-strong hover:text-text"
                          }`}
                        >
                          {active && <Check size={15} className="text-primary-light" />}
                          {g === "MALE" ? t("settings.men") : t("settings.women")}
                        </button>
                      );
                    })}
                  </div>
                </Field>
              </div>
            </div>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /> {t("settings.publicProfile")}</label>
            <Button onClick={() => void saveProfile()}>{t("settings.saveChanges")}</Button>
          </Card>
        )}

        {tab === "privacy" && (
          <div className="space-y-4">
            <Card className="space-y-4">
              <label className="flex items-center justify-between text-sm">
                <span>{t("settings.appearInSocial")}</span>
                <input type="checkbox" checked={socialEnabled} onChange={(e) => setSocialEnabled(e.target.checked)} />
              </label>
              <label className="flex items-center justify-between text-sm">
                <span>{t("settings.publicProfileShort")}</span>
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
              </label>
              <Button variant="secondary" onClick={() => void saveProfile()}>{t("settings.savePrivacy")}</Button>
            </Card>
            <Card className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold">{t("settings.language")}</h2>
                <p className="mt-0.5 text-xs text-text-dim">
                  {locale === "es" ? "Elige el idioma de la aplicación. Se aplica al instante." : "Choose the app language. Applies instantly."}
                </p>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {([["es", "🇪🇸 Español"], ["en", "🇺🇸 English"]] as const).map(([l, label]) => (
                  <button
                    key={l}
                    type="button"
                    onClick={() => setLocale(l as Locale)}
                    className={`focus-ring flex min-h-11 items-center justify-center gap-2 rounded-2xl border px-3 py-2.5 text-sm font-medium transition ${
                      locale === l ? "border-primary-light/60 bg-primary-soft text-text" : "border-border text-text-dim hover:border-border-strong hover:text-text"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </Card>
            <Card className="space-y-4">
              <div>
                <h2 className="text-sm font-semibold">{t("settings.connectionQuality")}</h2>
                <p className="mt-0.5 text-xs text-text-dim">
                  {t("settings.connectionHint")}
                </p>
              </div>
              <NetModePicker />
            </Card>
            <Card>
              <h2 className="mb-3 text-sm font-semibold">{t("settings.blockedUsers")}</h2>
              {blocks.length === 0 ? <p className="text-sm text-text-dim">{t("settings.noBlocked")}</p> : (
                <ul className="divide-y divide-border">
                  {blocks.map((b) => (
                    <li key={b.userId} className="flex items-center justify-between py-3">
                      <span>{b.displayName ?? b.username ?? b.userId}</span>
                      <Button variant="ghost" onClick={() => void unblock(b.userId)}>{t("settings.unblock")}</Button>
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

const NET_OPTIONS: { value: NetOverride; labelKey: TranslationKey; hintKey: TranslationKey }[] = [
  { value: "auto", labelKey: "settings.netAuto", hintKey: "settings.netAutoHint" },
  { value: "good", labelKey: "settings.netGood", hintKey: "settings.netGoodHint" },
  { value: "limited", labelKey: "settings.netLimited", hintKey: "settings.netLimitedHint" },
  { value: "extreme", labelKey: "settings.netSaver", hintKey: "settings.netSaverHint" },
];

function NetModePicker() {
  const { t } = useT();
  const override = useNetStore((s) => s.override);
  const detected = useNetStore((s) => s.detected);
  const setOverride = useNetStore((s) => s.setOverride);
  const levelKey: TranslationKey =
    detected === "good" ? "settings.detectedGood" : detected === "limited" ? "settings.detectedLimited" : "settings.detectedSlow";
  return (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
      {NET_OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => setOverride(o.value)}
          className={`focus-ring rounded-2xl border px-3 py-3 text-left transition ${
            override === o.value ? "border-primary-light/60 bg-primary-soft" : "border-border hover:border-border-strong"
          }`}
        >
          <span className="block text-sm font-medium">{t(o.labelKey)}</span>
          <span className="mt-0.5 block text-[11px] leading-tight text-text-dim">{t(o.hintKey)}</span>
        </button>
      ))}
      <p className="col-span-full text-[11px] text-text-dim">
        {t("settings.detected", { level: t(levelKey) })}
      </p>
    </div>
  );
}

export default function SettingsPage() {
  return <AuthGuard><Suspense><SettingsInner /></Suspense></AuthGuard>;
}
