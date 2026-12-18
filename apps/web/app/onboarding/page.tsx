"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";

export default function OnboardingPage() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const fetchMe = useAuth((s) => s.fetchMe);
  const [displayName, setDisplayName] = useState(user?.displayName ?? "");
  const [bio, setBio] = useState("");
  const [country, setCountry] = useState("");
  const [languages, setLanguages] = useState("");
  const [socialEnabled, setSocialEnabled] = useState(true);
  const [privateEnabled, setPrivateEnabled] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api.get<{ profile: { displayName?: string; bio?: string | null; country?: string | null } }>("/profiles/me")
      .then((d) => {
        setDisplayName(d.profile.displayName ?? "");
        setBio(d.profile.bio ?? "");
        setCountry(d.profile.country ?? "");
      })
      .catch(() => {});
    api.get<{ preferences: { socialEnabled: boolean; privateEnabled: boolean } }>("/profiles/preferences")
      .then((d) => {
        setSocialEnabled(d.preferences?.socialEnabled ?? true);
        setPrivateEnabled(d.preferences?.privateEnabled ?? false);
      })
      .catch(() => {});
  }, []);

  async function save() {
    setSaving(true);
    try {
      await api.patch("/profiles/me", {
        displayName,
        bio: bio || undefined,
        country: country || undefined,
        languages: languages.split(",").map((l) => l.trim()).filter(Boolean),
      });
      await api.patch("/profiles/preferences", { socialEnabled, privateEnabled });
      await fetchMe();
      router.replace("/social");
    } finally {
      setSaving(false);
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-lg px-4 py-12">
          <Card>
            <h1 className="text-2xl font-bold">Set up your profile</h1>
            <p className="mt-1 text-sm text-text-dim">This is what other users will see.</p>
            <div className="mt-6 space-y-4">
              <Field label="Display name">
                <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              </Field>
              <Field label="Bio (optional)">
                <textarea value={bio} onChange={(e) => setBio(e.target.value)} rows={3} className="w-full rounded-xl border border-border bg-surface px-4 py-2.5" />
              </Field>
              <Field label="Country (ISO code, e.g. US)">
                <Input value={country} onChange={(e) => setCountry(e.target.value.toUpperCase().slice(0, 2))} maxLength={2} />
              </Field>
              <Field label="Languages (comma separated)">
                <Input value={languages} onChange={(e) => setLanguages(e.target.value)} placeholder="en, es, fr" />
              </Field>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={socialEnabled} onChange={(e) => setSocialEnabled(e.target.checked)} />
                Enable VYNK Social (free random calls)
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={privateEnabled} onChange={(e) => setPrivateEnabled(e.target.checked)} />
                I'm interested in VYNK Private (requires age verification)
              </label>
              <Button className="w-full" onClick={() => void save()} disabled={saving || displayName.length < 2}>
                {saving ? "Saving…" : "Continue"}
              </Button>
            </div>
          </Card>
        </main>
      </div>
    </AuthGuard>
  );
}
