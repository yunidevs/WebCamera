"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@vynk/validation";
import { api } from "@/lib/api";
import { useAuth, type AuthUser } from "@/stores/auth";
import { GoogleButton } from "@/components/GoogleButton";
import { Button, Field, Input } from "@/components/ui";

export default function LoginPage() {
  const router = useRouter();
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

  async function onSubmit(data: LoginInput) {
    setError("");
    try {
      await api.post("/auth/login", data);
      await fetchMe();
      const me = useAuth.getState().user as AuthUser | null;
      router.replace(me && me.onboardingCompleted === false ? "/onboarding" : "/social");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed");
    }
  }

  return (
    <main className="safe-y relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-5 py-10">
      <div className="pointer-events-none absolute -top-32 h-[420px] w-[620px] rounded-full bg-primary/15 blur-[120px]" />
      <div className="relative w-full max-w-sm text-center">
        <Link href="/" className="font-display text-3xl font-semibold">
          VYNK
        </Link>
        <h1 className="mt-8 text-2xl font-semibold">Welcome back</h1>
        <p className="mt-2 text-sm text-text-dim">Sign in to continue your conversations.</p>

        <div className="mt-8">
          <GoogleButton onError={setError} />
        </div>
        {error && <p className="mt-4 text-sm text-danger">{error}</p>}

        <div className="my-6 flex items-center gap-4 text-xs text-text-dim">
          <span className="h-px flex-1 bg-border" />
          or
          <span className="h-px flex-1 bg-border" />
        </div>

        {!showLegacy ? (
          <button
            onClick={() => setShowLegacy(true)}
            className="text-sm text-text-dim underline-offset-4 hover:text-text hover:underline"
          >
            Sign in with email (existing account)
          </button>
        ) : (
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4 text-left">
            <Field label="Email" error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...register("email")} />
            </Field>
            <Field label="Password" error={errors.password?.message}>
              <Input type="password" autoComplete="current-password" {...register("password")} />
            </Field>
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Logging in…" : "Log in"}
            </Button>
            <Link href="/forgot-password" className="block text-center text-xs text-text-dim hover:text-text">
              Forgot password?
            </Link>
          </form>
        )}

        <p className="mt-8 text-sm text-text-dim">
          New to VYNK?{" "}
          <Link href="/register" className="font-medium text-primary-light hover:underline">
            Create account
          </Link>
        </p>
      </div>
    </main>
  );
}
