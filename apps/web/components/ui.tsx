"use client";

import Link from "next/link";
import { useEffect, type ReactNode } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/stores/auth";

/** ProMeetHub wordmark and meeting icon. */
export function Logo({ href = "/", className = "" }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={`focus-ring inline-flex items-center gap-2 font-display text-[1.45rem] font-semibold leading-none tracking-tight text-text ${className}`}
      aria-label="ProMeetHub"
    >
      <svg aria-hidden="true" viewBox="0 0 32 32" className="h-8 w-8 shrink-0">
        <rect width="32" height="32" rx="10" fill="#111a33" />
        <circle cx="13" cy="12" r="3.25" fill="#72ddff" />
        <circle cx="22" cy="14" r="2.75" fill="#9b8cff" />
        <path d="M6.5 24c.55-3.7 3.1-6 6.5-6s5.95 2.3 6.5 6" fill="none" stroke="#72ddff" strokeLinecap="round" strokeWidth="2.5" />
        <path d="M19 19.2c.75-.8 1.75-1.2 3-1.2 2.1 0 3.6 1.45 4 4" fill="none" stroke="#9b8cff" strokeLinecap="round" strokeWidth="2.5" />
      </svg>
      <span>ProMeet<span className="text-primary-light">Hub</span></span>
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
