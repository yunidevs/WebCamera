"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Logo } from "@/components/ui";
import { Avatar, AVATAR_PRESETS } from "@/components/Avatar";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useT, type TranslationKey } from "@/lib/i18n";
import { Camera, Check } from "lucide-react";

type Gender = "MALE" | "FEMALE";

const STEP_KEYS: TranslationKey[] = ["onb.step1", "onb.step2", "onb.step3", "onb.step4", "onb.step5"];

export default function OnboardingPage() {
  const router = useRouter();
  const { t } = useT();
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
      setError(t("onb.onlyImages"));
      return;
    }
    if (f.size > 5 * 1024 * 1024) {
      setError(t("onb.imageTooBig"));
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
      setError(e instanceof ApiError && e.status === 403 ? t("onb.mustBe18") : e instanceof Error ? e.message : t("onb.somethingWrong"));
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
        <div className="pointer-events-none absolute -top-40 left-1/2 h-[420px] w-[640px] -translate-x-1/2 rounded-full bg-primary/14 blur-[130px]" />
        <div className="relative w-full max-w-md">
          <div className="mb-8 flex justify-center">
            <Logo />
          </div>
          <div className="mb-10 flex items-center justify-center gap-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all duration-300 ${i === step ? "w-10 bg-primary-light" : i < step ? "w-4 bg-primary" : "w-4 bg-border"}`}
              />
            ))}
          </div>

          <h1 className="text-center font-display text-3xl font-medium">{t(STEP_KEYS[step] ?? "onb.step1")}</h1>

          <div className="mt-8">
            {step === 0 && (
              <div>
                <input
                  value={alias}
                  onChange={(e) => setAlias(e.target.value)}
                  placeholder={t("onb.aliasPlaceholder")}
                  maxLength={30}
                  autoFocus
                  className="focus-ring w-full rounded-2xl border border-border bg-surface px-5 py-4 text-center text-lg outline-none transition placeholder:text-text-dim/60 hover:border-border-strong focus:border-primary-light"
                />
                <p className="mt-3 text-center text-xs text-text-dim">{t("onb.aliasHint")}</p>
              </div>
            )}

            {step === 1 && (
              <div className="grid grid-cols-2 gap-4">
                {([["MALE", "onb.man"], ["FEMALE", "onb.woman"]] as const).map(([v, key]) => (
                  <button
                    key={v}
                    onClick={() => setGender(v)}
                    className={`focus-ring rounded-2xl border px-6 py-8 text-lg font-medium transition ${
                      gender === v
                        ? "border-primary-light/60 bg-primary-soft text-text"
                        : "border-border bg-surface text-text-dim hover:border-primary/50 hover:text-text"
                    }`}
                  >
                    {t(key)}
                  </button>
                ))}
              </div>
            )}

            {step === 2 && (
              <div className="grid grid-cols-2 gap-4">
                {([["settings.women", "onb.meetWomen", "FEMALE"], ["settings.men", "onb.meetMen", "MALE"]] as const).map(([labelKey, meetKey, v]) => (
                  <button
                    key={v}
                    onClick={() => setInterestedIn(v as Gender)}
                    className={`focus-ring rounded-2xl border px-6 py-8 text-center transition ${
                      interestedIn === v
                        ? "border-primary-light/60 bg-primary-soft"
                        : "border-border bg-surface hover:border-primary/50"
                    }`}
                  >
                    <div className="text-lg font-medium">{t(labelKey)}</div>
                    <div className="mt-1 text-xs text-text-dim">{t("onb.iWantTo")} {t(meetKey)}</div>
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
                  className="focus-ring w-full rounded-2xl border border-border bg-surface px-5 py-4 text-center text-2xl outline-none transition placeholder:text-text-dim/40 hover:border-border-strong focus:border-primary-light"
                />
                {ageTooYoung && (
                  <p className="mt-3 text-sm text-danger">{t("onb.ageTooYoung")}</p>
                )}
                <p className="mt-3 text-xs text-text-dim">{t("onb.ageHint")}</p>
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
                    <img src={photoPreview} alt={t("onb.preview")} className="h-full w-full object-cover" />
                  ) : (
                    <span className="flex flex-col items-center gap-1 text-text-dim">
                      <Camera size={22} />
                      <span className="text-xs">{t("onb.uploadPhoto")}</span>
                    </span>
                  )}
                </button>
                {photoFile && <p className="text-center text-xs text-success">{photoFile.name}</p>}

                {/* preset avatars */}
                <div>
                  <p className="mb-2 text-center text-xs uppercase tracking-wider text-text-dim">{t("onb.pickAvatar")}</p>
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
                <p className="text-center text-xs text-text-dim">{t("onb.photoOptional")}</p>
              </div>
            )}
          </div>

          {error && <p className="mt-4 text-center text-sm text-danger">{error}</p>}

          <div className="mt-8 flex gap-3">
            {step > 0 && (
              <button
                onClick={() => setStep(step - 1)}
                className="focus-ring flex-1 rounded-full border border-border-strong py-3.5 text-sm font-medium text-text-dim transition hover:border-border hover:text-text"
              >
                {t("onb.back")}
              </button>
            )}
            <button
              onClick={next}
              disabled={!canNext || saving}
              className="focus-ring flex-[2] rounded-xl bg-primary-strong py-3.5 text-sm font-semibold text-white shadow-[var(--shadow-glow-primary)] transition-all duration-200 hover:bg-primary-strong active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-40 disabled:active:scale-100"
            >
              {saving ? t("onb.saving") : step === 4 ? t("onb.finish") : t("onb.continue")}
            </button>
          </div>
        </div>
      </main>
    </AuthGuard>
  );
}
