"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/stores/auth";

/** Wordmark — the electric-blue "V" is VYNK's interface signature. */
export function Logo({ href = "/", className = "" }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={`focus-ring font-display text-[1.65rem] font-medium leading-none tracking-tight text-text ${className}`}
      aria-label="VYNK"
    >
      <span className="text-primary-light">V</span>YNK
    </Link>
  );
}

export function Button({
  children,
  variant = "primary",
  className = "",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" | "ghost" }) {
  const styles = {
    primary:
      "bg-primary-strong text-white shadow-[var(--shadow-glow-primary)] hover:bg-primary-strong active:bg-primary-strong",
    secondary:
      "bg-surface-2 text-text border border-border-strong hover:border-primary-light/50 hover:bg-surface-3",
    danger:
      "bg-danger/15 text-red-300 border border-danger/40 hover:bg-danger/25 hover:text-red-200",
    ghost: "text-text-dim hover:text-text hover:bg-surface-2",
  }[variant];
  return (
    <button
      className={`focus-ring inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] px-5 py-2.5 text-sm font-semibold transition-all duration-200 ease-out active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-50 disabled:active:scale-100 ${styles} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <input
      className="focus-ring w-full rounded-[var(--radius-control)] border border-border bg-surface px-4 py-3 text-base text-text transition-colors duration-200 placeholder:text-text-faint hover:border-border-strong focus:border-primary-light/70 focus:bg-surface-2"
      {...props}
    />
  );
}

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      className="focus-ring w-full resize-y rounded-[var(--radius-control)] border border-border bg-surface px-4 py-3 text-base text-text transition-colors duration-200 placeholder:text-text-faint hover:border-border-strong focus:border-primary-light/70 focus:bg-surface-2"
      {...props}
    />
  );
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return (
    <div className={`rounded-[var(--radius-card)] border border-border bg-surface p-5 shadow-[var(--shadow-card)] sm:p-6 ${className}`}>
      {children}
    </div>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-[13px] font-medium tracking-wide text-text-dim">{label}</span>
      {children}
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  );
}

export function Spinner({ className = "" }: { className?: string }) {
  return (
    <div
      className={`h-6 w-6 animate-spin rounded-full border-2 border-primary-light/30 border-t-primary-light ${className}`}
      role="status"
      aria-label="Loading"
    />
  );
}

export function AuthGuard({ children, roles }: { children: ReactNode; roles?: string[] }) {
  const { user, loading } = useAuth();
  const router = useRouter();
  const pathname = usePathname();
  const onOnboarding = pathname === "/onboarding";

  useEffect(() => {
    if (loading) return;
    if (!user) {
      router.replace("/login");
      return;
    }
    if (!onOnboarding && user.onboardingCompleted === false) {
      router.replace("/onboarding");
      return;
    }
    if (roles && !roles.includes(user.role)) router.replace("/social");
  }, [user, loading, router, roles, onOnboarding]);

  if (loading || !user) {
    return (
      <div className="flex min-h-[100dvh] items-center justify-center bg-bg">
        <Spinner />
      </div>
    );
  }
  if (roles && !roles.includes(user.role)) return null;
  return <>{children}</>;
}
