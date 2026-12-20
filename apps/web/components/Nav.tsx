"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Coins, LogOut } from "lucide-react";
import { useAuth } from "@/stores/auth";
import { useT, useLocaleStore, type Locale } from "@/lib/i18n";
import { Button, Logo } from "./ui";
import { IncomingCall } from "./IncomingCall";
import { BottomNav } from "./BottomNav";

const TAB_KEYS = [
  { href: "/social", key: "nav.discover" },
  { href: "/social/match", key: "nav.match" },
  { href: "/rooms", key: "nav.rooms" },
  { href: "/settings", key: "nav.settings" },
] as const;

export function LocaleSelect({ className = "" }: { className?: string }) {
  const locale = useLocaleStore((s) => s.locale);
  const setLocale = useLocaleStore((s) => s.setLocale);
  return (
    <select
      aria-label="Language / Idioma"
      value={locale}
      onChange={(e) => setLocale(e.target.value as Locale)}
      className={`focus-ring cursor-pointer rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium text-text-dim outline-none transition hover:border-border-strong hover:text-text ${className}`}
    >
      <option value="es">ES</option>
      <option value="en">EN</option>
    </select>
  );
}

export function Nav() {
  const { user, logout } = useAuth();
  const router = useRouter();
  const { t } = useT();
  const pathname = usePathname();
  const showBottomNav = !!user; // BottomNav self-filters excluded routes
  const isCallRoute = pathname.startsWith("/social/call") || /^\/rooms\/(?!join\/)[^/]+/.test(pathname);
  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <>
    {user && !isCallRoute && <IncomingCall />}
    <nav className="sticky top-0 z-[var(--z-navigation)] border-b border-border/70 bg-bg/88 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Logo />
        {user ? (
          <div className="flex items-center gap-1 sm:gap-2">
            <div className="hidden items-center gap-1 md:flex">
              {TAB_KEYS.map((l) => {
                const active = isActive(l.href);
                return (
                  <Link
                    key={l.href}
                    href={l.href}
                    aria-current={active ? "page" : undefined}
                    className={`focus-ring relative rounded-full px-4 py-2 text-sm font-medium transition-colors duration-200 ${
                      active ? "bg-surface-2 text-text" : "text-text-dim hover:text-text"
                    }`}
                  >
                    {t(l.key)}
                    {active && <span className="absolute inset-x-4 -bottom-[13px] h-px bg-primary-light/80" />}
                  </Link>
                );
              })}
              {(user.role === "ADMIN" || user.role === "MODERATOR") && (
                <Link
                  href="/admin"
                  className={`focus-ring rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                    isActive("/admin") ? "bg-surface-2 text-text" : "text-primary-light hover:bg-surface-2"
                  }`}
                >
                  {t("nav.admin")}
                </Link>
              )}
            </div>
            <LocaleSelect className="hidden sm:block" />
            <Link
              href="/settings/coins"
              aria-label={`${t("nav.coins")}: ${user.wallet?.balance ?? 0}`}
              className="focus-ring flex h-10 items-center gap-1.5 rounded-full border border-primary-light/25 bg-primary-soft px-3 text-sm font-semibold text-primary-light transition hover:border-primary-light/50"
            >
              <Coins size={16} aria-hidden="true" />
              <span>{user.wallet?.balance ?? 0}</span>
            </Link>
            <span className="ml-1 hidden max-w-[10rem] truncate text-sm font-medium text-text-dim lg:inline">
              {user.displayName ?? user.username}
            </span>
            <button
              type="button"
              onClick={() => {
                void logout()
                  .catch((error) => console.error("Logout failed:", error))
                  .finally(() => router.replace("/login"));
              }}
              aria-label={t("nav.logout")}
              title={t("nav.logout")}
              className="focus-ring flex h-10 w-10 items-center justify-center rounded-full text-text-dim transition hover:bg-surface-2 hover:text-text"
            >
              <LogOut size={18} />
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-2">
            <LocaleSelect />
            <Link href="/login" className="focus-ring rounded-full px-3 py-2 text-sm font-medium text-text-dim transition hover:text-text">
              {t("nav.signin")}
            </Link>
            <Link href="/register"><Button className="px-4">{t("nav.start")}</Button></Link>
          </div>
        )}
      </div>
    </nav>
    {showBottomNav && !isCallRoute && <BottomNav />}
    </>
  );
}
