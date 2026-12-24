"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@promeethub/validation";
import { api } from "@/lib/api";
import { useAuth, type AuthUser } from "@/stores/auth";
import { useT } from "@/lib/i18n";
import { GoogleButton } from "@/components/GoogleButton";
import { LocaleSelect } from "@/components/Nav";
import { Button, Field, Input, Logo, Spinner } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
  const { t } = useT();
  const fetchMe = useAuth((s) => s.fetchMe);
  const user = useAuth((s) => s.user);
  const sessionLoading = useAuth((s) => s.loading);
  const [error, setError] = useState("");
  const [showLegacy, setShowLegacy] = useState(false);

  // Already authenticated → skip the login screen entirely
  useEffect(() => {
    if (!sessionLoading && user) router.replace("/social");
  }, [user, sessionLoading, router]);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  if (sessionLoading || user) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-bg">
        <Spinner className="h-8 w-8" />
      </main>
    );
  }

  async function onSubmit(data: LoginInput) {
    setError("");
    try {
      await api.post("/auth/login", data);
      await fetchMe();
      const me = useAuth.getState().user as AuthUser | null;
      router.replace(me && me.onboardingCompleted === false ? "/onboarding" : "/social");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("auth.loginFailed"));
    }
  }

  return (
    <main className="safe-y relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-5 py-10">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[460px] w-[720px] -translate-x-1/2 rounded-full bg-primary/8 blur-[130px]" />
      <div className="absolute right-4 top-4 z-10">
        <LocaleSelect />
      </div>
      <div className="rise-in relative w-full max-w-sm rounded-[var(--radius-card)] border border-border bg-surface/92 p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <Logo className="text-3xl" />
        <h1 className="font-display mt-10 text-3xl font-medium">{t("auth.welcomeBack")}</h1>
        <p className="mt-2 text-sm text-text-dim">{t("auth.loginSub")}</p>

        <div className="mt-8">
          <GoogleButton onError={setError} />
        </div>
        {error && <p className="mt-4 text-sm text-danger">{error}</p>}

        <div className="my-6 flex items-center gap-4 text-xs text-text-dim">
          <span className="h-px flex-1 bg-border" />
          {t("auth.or")}
          <span className="h-px flex-1 bg-border" />
        </div>

        {!showLegacy ? (
          <button
            onClick={() => setShowLegacy(true)}
            className="text-sm text-text-dim underline-offset-4 hover:text-text hover:underline"
          >
            {t("auth.emailLogin")}
          </button>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 text-left">
            <Field label={t("common.email")} error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...register("email")} />
            </Field>
            <Field label={t("common.password")} error={errors.password?.message}>
              <Input type="password" autoComplete="current-password" {...register("password")} />
            </Field>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? t("auth.loggingIn") : t("auth.logIn")}
            </Button>
            <Link href="/forgot-password" className="block text-center text-xs text-text-dim hover:text-text">
              {t("auth.forgotPassword")}
            </Link>
          </form>
        )}

        <p className="mt-8 text-sm text-text-dim">
          {t("auth.newToProMeetHub")}{" "}
          <Link href="/register" className="font-medium text-primary-light hover:underline">
            {t("auth.createAccount")}
          </Link>
        </p>
      </div>
    </main>
  );
}
