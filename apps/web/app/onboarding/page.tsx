"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Avatar, AVATAR_PRESETS } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { Camera, Check } from "lucide-react";

type Gender = "MALE" | "FEMALE";

const STEP_TITLES = ["What alias you?", "What describes you?", "Who would you like to meet?", "How old are you?", "Add your photo"];

export default function OnboardingPage() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const fetchMe = useAuth((s) => s.fetchMe);
  const [step, setStep] = useState(0);
  const [alias, setAlias] = useState(user?.username ?? "");
  const [gender, setGender] = useState<Gender | null>(null);
  const [interestedIn, setInterestedIn] = useState<Gender | null>(null);
  const [age, setAge] = useState("");
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoPreview, setPhotoPreview] = useState<string | null>(null);
  const [avatarPick, setAvatarPick] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const ageNum = Number(age);
  const ageValid = Number.isInteger(ageNum) && ageNum >= 18 && ageNum <= 120;
  const ageTooYoung = age !== "" && Number.isInteger(ageNum) && ageNum > 0 && ageNum < 18;

  const canNext =
    (step === 0 && /^[a-zA-Z0-9_]{2,30}$/.test(alias)) ||
    (step === 1 && gender !== null) ||
    (step === 2 && interestedIn !== null) ||
    (step === 3 && ageValid) ||
    step === 4;

  function pickPhoto(e: React.ChangeEvent<HTMLInputElement>) {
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
    setPhotoFile(f);
    setPhotoPreview(URL.createObjectURL(f));
    setAvatarPick(null);
  }

  async function finish() {
    setSaving(true);
    setError("");
    try {
      await api.post("/auth/onboarding", {
        alias: alias.trim(),
        gender,
        interestedIn: interestedIn ? [interestedIn] : [],
        age: ageNum,
      });
      // Optional photo step: upload takes precedence over preset avatar
      if (photoFile) {
        const form = new FormData();
        form.append("avatar", photoFile);
        await api.upload("/profiles/avatar", form);
      } else if (avatarPick) {
        await api.patch("/profiles/me", { avatarUrl: avatarPick });
      }
      await fetchMe();
      router.replace("/social");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? "You must be at least 18 years old to use VYNK." : e instanceof Error ? e.message : "Something went wrong");
      setSaving(false);
    }
  }

  function next() {
    if (step < 4) setStep(step + 1);
    else void finish();
  }

  return (
    <AuthGuard>
      <main className="safe-y relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-5 pb-10 pt-8">
        <div className="pointer-events-none absolute -top-32 h-[420px] w-[620px] rounded-full bg-primary/15 blur-[120px]" />
        <div className="relative w-full max-w-md">
          <div className="mb-10 flex items-center justify-center gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${i === step ? "w-8 bg-primary-light" : i < step ? "w-4 bg-primary" : "w-4 bg-border"}`}
              />
            ))}
          </div>

          <h1 className="text-center font-display text-3xl font-medium">{STEP_TITLES[step]}</h1>

          <div className="mt-8">
            {step === 0 && (
              <div>
                <input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder="Your alias"
                  maxLength={30}
                  autoFocus
                  className="w-full rounded-2xl border border-border bg-surface px-5 py-4 text-center text-lg outline-none transition placeholder:text-text-dim/60 focus:border-primary-light"
                />
                <p className="mt-3 text-center text-xs text-text-dim">Letters, numbers and underscores. This is what people will see.</p>
              </div>
            )}

            {step === 1 && (
              <div className="grid grid-cols-2 gap-4">
                {([["MALE", "Man"], ["FEMALE", "Woman"]] as const).map(([v, label]) => (
                  <button
                    key={v}
                    onClick={() => setGender(v)}
                    className={`rounded-2xl border px-6 py-8 text-lg font-medium transition ${
                      gender === v
                        ? "border-primary-light bg-primary/20 text-text"
                        : "border-border bg-surface text-text-dim hover:border-primary/60 hover:text-text"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            {step === 2 && (
              <div className="grid grid-cols-2 gap-4">
                {([["Women", "meet women", "FEMALE"], ["Men", "meet men", "MALE"]] as const).map(([label, sub, v]) => (
                  <button
                    key={v}
                    onClick={() => setInterestedIn(v as Gender)}
                    className={`rounded-2xl border px-6 py-8 text-center transition ${
                      interestedIn === v
                        ? "border-primary-light bg-primary/20"
                        : "border-border bg-surface hover:border-primary/60"
                    }`}
                  >
                    <div className="text-lg font-medium">{label}</div>
                    <div className="mt-1 text-xs text-text-dim">I want to {sub}</div>
                  </button>
                ))}
              </div>
            )}

            {step === 3 && (
              <div className="text-center">
                <input
                  type="number"
                  inputMode="numeric"
                  min={18}
                  max={120}
                  value={age}
                  onChange={(e) => setAge(e.target.value)}
                  placeholder="18"
                  autoFocus
                  className="w-full rounded-2xl border border-border bg-surface px-5 py-4 text-center text-2xl outline-none transition placeholder:text-text-dim/40 focus:border-primary-light"
                />
                {ageTooYoung && (
                  <p className="mt-3 text-sm text-danger">VYNK is for adults only. You must be at least 18 years old.</p>
                )}
                <p className="mt-3 text-xs text-text-dim">Self-declared age. You confirm you are 18 or older.</p>
              </div>
            )}

            {step === 4 && (
              <div className="space-y-5">
                {/* upload */}
                <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickPhoto} />
                <button
                  onClick={() => fileRef.current?.click()}
                  className="group relative mx-auto flex h-32 w-32 items-center justify-center overflow-hidden rounded-full border-2 border-dashed border-border bg-surface transition hover:border-primary"
                >
                  {photoPreview ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={photoPreview} alt="Preview" className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-text-dim">
                      <Camera size={22} />
                      <span className="text-xs">Upload photo</span>
                    </span>
                  )}
                </button>
                {photoFile && <p className="text-center text-xs text-success">{photoFile.name}</p>}

                {/* preset avatars */}
                <div>
                  <p className="mb-2 text-center text-xs uppercase tracking-wider text-text-dim">Or pick an avatar</p>
                  <div className="flex justify-center gap-4">
                    {(["male", "female"] as const).map((k) => (
                      <button
                        key={k}
                        onClick={() => {
                          setAvatarPick(AVATAR_PRESETS[k]);
                          setPhotoFile(null);
                          setPhotoPreview(null);
                        }}
                        className={`relative h-20 w-20 overflow-hidden rounded-full ring-2 transition ${
                          avatarPick === AVATAR_PRESETS[k] ? "ring-primary-light" : "ring-transparent hover:ring-primary/50"
                        }`}
                      >
                        <Avatar src={AVATAR_PRESETS[k]} name={k} className="h-full w-full" />
                        {avatarPick === AVATAR_PRESETS[k] && (
                          <span className="absolute inset-0 flex items-center justify-center bg-black/40">
                            <Check size={18} className="text-white" />
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
                <p className="text-center text-xs text-text-dim">Optional — you can change it anytime in Settings.</p>
              </div>
            )}
          </div>

          {error && <p className="mt-4 text-center text-sm text-danger">{error}</p>}

          <div className="mt-8 flex gap-3">
            {step > 0 && (
              <button
                onClick={() => setStep(step - 1)}
                className="flex-1 rounded-full border border-border py-3.5 text-sm font-medium text-text-dim transition hover:text-text"
              >
                Back
              </button>
            )}
            <button
              onClick={next}
              disabled={!canNext || saving}
              className="flex-[2] rounded-full bg-primary py-3.5 text-sm font-semibold text-white transition hover:bg-primary-light disabled:cursor-not-allowed disabled:opacity-40"
            >
              {saving ? "Saving…" : step === 4 ? "Finish" : step === 3 ? "Continue" : "Continue"}
            </button>
          </div>
        </div>
      </main>
    </AuthGuard>
  );
}
