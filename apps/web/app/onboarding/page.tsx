"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";

type Gender = "MALE" | "FEMALE";

const STEP_TITLES = ["What alias you?", "What describes you?", "Who would you like to meet?", "How old are you?"];

export default function OnboardingPage() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const fetchMe = useAuth((s) => s.fetchMe);
  const [step, setStep] = useState(0);
  const [alias, setAlias] = useState(user?.username ?? "");
  const [gender, setGender] = useState<Gender | null>(null);
  const [interestedIn, setInterestedIn] = useState<Gender | null>(null);
  const [age, setAge] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const ageNum = Number(age);
  const ageValid = Number.isInteger(ageNum) && ageNum >= 18 && ageNum <= 120;
  const ageTooYoung = age !== "" && Number.isInteger(ageNum) && ageNum > 0 && ageNum < 18;

  const canNext =
    (step === 0 && /^[a-zA-Z0-9_]{2,30}$/.test(alias)) ||
    (step === 1 && gender !== null) ||
    (step === 2 && interestedIn !== null) ||
    (step === 3 && ageValid);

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
      await fetchMe();
      router.replace("/social");
    } catch (e) {
      setError(e instanceof ApiError && e.status === 403 ? "You must be at least 18 years old to use VYNK." : e instanceof Error ? e.message : "Something went wrong");
      setSaving(false);
    }
  }

  function next() {
    if (step < 3) setStep(step + 1);
    else void finish();
  }

  return (
    <AuthGuard>
      <main className="relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-5">
        <div className="pointer-events-none absolute -top-32 h-[420px] w-[620px] rounded-full bg-primary/15 blur-[120px]" />
        <div className="relative w-full max-w-md">
          <div className="mb-10 flex items-center justify-center gap-2">
            {[0, 1, 2, 3].map((i) => (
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
              {saving ? "Saving…" : step === 3 ? "Start meeting people" : "Continue"}
            </button>
          </div>
        </div>
      </main>
    </AuthGuard>
  );
}
