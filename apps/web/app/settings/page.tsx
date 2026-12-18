"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGuard, Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";

function SettingsInner() {
  const params = useSearchParams();
  const user = useAuth((s) => s.user);
  const fetchMe = useAuth((s) => s.fetchMe);
  const [tab, setTab] = useState(params.get("tab") ?? "profile");
  const [msg, setMsg] = useState("");

  // profile state
  const [displayName, setDisplayName] = useState("");
  const [bio, setBio] = useState("");
  const [country, setCountry] = useState("");
  const [languages, setLanguages] = useState("");
  const [isPublic, setIsPublic] = useState(true);
  const [socialEnabled, setSocialEnabled] = useState(true);
  const [privateEnabled, setPrivateEnabled] = useState(false);
  const [blocks, setBlocks] = useState<{ userId: string; displayName?: string; username?: string }[]>([]);
  const [verification, setVerification] = useState<{ status: string; ageVerified: boolean } | null>(null);
  const [creatorRate, setCreatorRate] = useState("STANDARD");

  useEffect(() => {
    api.get<{ profile: Record<string, unknown> }>("/profiles/me").then((d) => {
      const p = d.profile as { displayName?: string; bio?: string | null; country?: string | null; languages?: string[]; isPublic?: boolean };
      setDisplayName(p.displayName ?? ""); setBio(p.bio ?? ""); setCountry(p.country ?? "");
      setLanguages((p.languages ?? []).join(", ")); setIsPublic(p.isPublic ?? true);
    }).catch(() => {});
    api.get<{ preferences: { socialEnabled: boolean; privateEnabled: boolean } }>("/profiles/preferences").then((d) => {
      setSocialEnabled(d.preferences?.socialEnabled ?? true); setPrivateEnabled(d.preferences?.privateEnabled ?? false);
    }).catch(() => {});
    api.get<{ items: typeof blocks }>("/blocks").then((d) => setBlocks(d.items)).catch(() => {});
    api.get<{ verification: { status: string; ageVerified: boolean } }>("/verification/status").then((d) => setVerification(d.verification)).catch(() => {});
  }, []);

  async function saveProfile() {
    setMsg("");
    await api.patch("/profiles/me", { displayName, bio: bio || undefined, country: country || undefined, languages: languages.split(",").map((l) => l.trim()).filter(Boolean), isPublic });
    await api.patch("/profiles/preferences", { socialEnabled, privateEnabled });
    setMsg("Saved.");
    await fetchMe();
  }

  async function submitVerification(kind: "AGE" | "IDENTITY" | "CREATOR") {
    setMsg("");
    try {
      await api.post("/verification/submit", { kind });
      setMsg("Verification submitted — pending review.");
      const d = await api.get<{ verification: { status: string; ageVerified: boolean } }>("/verification/status");
      setVerification(d.verification);
      await fetchMe();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed");
    }
  }

  async function saveCreator() {
    setMsg("");
    try {
      await api.post("/creators/me", { displayName: displayName || user?.displayName || "Creator", rateTier: creatorRate });
      setMsg("Creator profile saved — pending approval.");
      await fetchMe();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed");
    }
  }

  async function unblock(userId: string) {
    await api.delete(`/blocks/${userId}`);
    setBlocks((b) => b.filter((x) => x.userId !== userId));
  }

  const tabs = ["profile", "verification", "creator", "blocks"];

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="mx-auto max-w-2xl px-4 py-8">
        <h1 className="mb-6 text-2xl font-bold">Settings</h1>
        <div className="mb-4 flex gap-2">
          {tabs.map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`rounded-lg px-4 py-2 text-sm capitalize ${tab === t ? "bg-primary text-white" : "border border-border"}`}>{t}</button>
          ))}
        </div>
        {msg && <p className="mb-4 text-sm text-success">{msg}</p>}

        {tab === "profile" && (
          <Card className="space-y-4">
            <Field label="Display name"><Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} /></Field>
            <Field label="Bio"><textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="w-full rounded-xl border border-border bg-surface-2 px-4 py-2.5" /></Field>
            <Field label="Country"><Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} maxLength={2} /></Field>
            <Field label="Languages"><Input value={languages} onChange={(e) => setLanguages(e.target.value)} /></Field>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} /> Public profile</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={socialEnabled} onChange={(e) => setSocialEnabled(e.target.checked)} /> VYNK Social</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={privateEnabled} onChange={(e) => setPrivateEnabled(e.target.checked)} /> VYNK Private interest</label>
            <Button onClick={() => void saveProfile()}>Save</Button>
          </Card>
        )}

        {tab === "verification" && (
          <Card className="space-y-4">
            <p className="text-sm text-text-dim">Status: <span className="font-semibold">{verification?.status ?? "UNVERIFIED"}</span></p>
            {verification?.status !== "VERIFIED" && (
              <div className="flex gap-3">
                <Button onClick={() => void submitVerification("AGE")}>Verify age (18+)</Button>
                <Button variant="secondary" onClick={() => void submitVerification("IDENTITY")}>Verify identity</Button>
              </div>
            )}
            <p className="text-xs text-text-dim">Verification is reviewed manually in this MVP. No documents are stored.</p>
          </Card>
        )}

        {tab === "creator" && (
          <Card className="space-y-4">
            <p className="text-sm text-text-dim">
              Creator status: <span className="font-semibold">{user?.creatorProfile?.status ?? "none"}</span>
            </p>
            {!user?.verification?.ageVerified ? (
              <p className="text-sm text-text-dim">Complete age verification first.</p>
            ) : (
              <>
                <Field label="Rate tier">
                  <select value={creatorRate} onChange={(e) => setCreatorRate(e.target.value)} className="w-full rounded-xl border border-border bg-surface-2 px-4 py-2.5">
                    <option value="BASIC">Basic — 10 credits/min</option>
                    <option value="STANDARD">Standard — 20 credits/min</option>
                    <option value="PREMIUM">Premium — 30 credits/min</option>
                  </select>
                </Field>
                <Button onClick={() => void saveCreator()}>Save creator profile</Button>
              </>
            )}
          </Card>
        )}

        {tab === "blocks" && (
          <Card>
            {blocks.length === 0 ? <p className="text-text-dim">No blocked users.</p> : (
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
        )}
      </main>
    </div>
  );
}

export default function SettingsPage() {
  return <AuthGuard><Suspense><SettingsInner /></Suspense></AuthGuard>;
}
