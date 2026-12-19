"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GoogleButton } from "@/components/GoogleButton";
import { useAuth } from "@/stores/auth";

export default function RegisterPage() {
  const router = useRouter();
  const user = useAuth((s) => s.user);
  const loading = useAuth((s) => s.loading);

  useEffect(() => {
    if (!loading && user) router.replace("/social");
  }, [user, loading, router]);

  return (
    <main className="safe-y relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-5 py-10">
      <div className="pointer-events-none absolute -top-32 h-[420px] w-[620px] rounded-full bg-primary/15 blur-[120px]" />
      <div className="relative w-full max-w-sm text-center">
        <Link href="/" className="font-display text-3xl font-semibold">
          VYNK
        </Link>
        <h1 className="mt-8 text-2xl font-semibold">Join VYNK and meet new people.</h1>
        <p className="mt-2 text-sm text-text-dim">
          Free 1:1 video calls with people from around the world.
        </p>

        <div className="mt-8">
          <GoogleButton />
        </div>

        <p className="mt-6 text-xs leading-relaxed text-text-dim">
          By continuing you agree to our{" "}
          <a href="#" className="underline hover:text-text">Terms</a> and{" "}
          <a href="#" className="underline hover:text-text">Privacy Policy</a>. VYNK is for adults 18+.
        </p>

        <p className="mt-6 text-sm text-text-dim">
          Already have an account?{" "}
          <Link href="/login" className="font-medium text-primary-light hover:underline">
            Sign in
          </Link>
        </p>
      </div>
    </main>
  );
}
