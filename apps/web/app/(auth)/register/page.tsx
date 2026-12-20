"use client";

import { useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { GoogleButton } from "@/components/GoogleButton";
import { LocaleSelect } from "@/components/Nav";
import { Logo, Spinner } from "@/components/ui";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";

export default function RegisterPage() {
  const router = useRouter();
  const { t } = useT();
  const user = useAuth((s) => s.user);
  const loading = useAuth((s) => s.loading);

  useEffect(() => {
    if (!loading && user) router.replace("/social");
  }, [user, loading, router]);

  if (loading || user) {
    return (
      <main className="flex min-h-[100dvh] items-center justify-center bg-bg">
        <Spinner className="h-8 w-8" />
      </main>
    );
  }

  return (
    <main className="safe-y relative flex min-h-[100dvh] flex-col items-center justify-center overflow-hidden px-5 py-10">
      <div className="pointer-events-none absolute -top-40 left-1/2 h-[460px] w-[720px] -translate-x-1/2 rounded-full bg-primary/8 blur-[130px]" />
      <div className="absolute right-4 top-4 z-10">
        <LocaleSelect />
      </div>
      <div className="rise-in relative w-full max-w-sm rounded-[var(--radius-card)] border border-border bg-surface/92 p-6 text-center shadow-[var(--shadow-card)] sm:p-8">
        <Logo className="text-3xl" />
        <h1 className="font-display mt-10 text-3xl font-medium">{t("auth.joinTitle")}</h1>
        <p className="mt-2 text-sm text-text-dim">
          {t("auth.registerSub")}
        </p>

        <div className="mt-8">
          <GoogleButton />
        </div>

        <p className="mt-6 text-xs leading-relaxed text-text-dim">
          {t("auth.termsPrefix")}{" "}
          <a href="#" className="underline hover:text-text">{t("auth.terms")}</a> {t("auth.and")}{" "}
          <a href="#" className="underline hover:text-text">{t("auth.privacy")}</a>. {t("auth.adultsOnly")}
        </p>

        <p className="mt-6 text-sm text-text-dim">
          {t("auth.haveAccount")}{" "}
          <Link href="/login" className="font-medium text-primary-light hover:underline">
            {t("auth.signin")}
          </Link>
        </p>
      </div>
    </main>
  );
}
