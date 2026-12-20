"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Compass, Shuffle, Users, Settings as SettingsIcon } from "lucide-react";
import { useT, type TranslationKey } from "@/lib/i18n";

const tabs: { href: string; key: TranslationKey; icon: typeof Compass }[] = [
  { href: "/social", key: "nav.discover", icon: Compass },
  { href: "/social/match", key: "nav.match", icon: Shuffle },
  { href: "/rooms", key: "nav.rooms", icon: Users },
  { href: "/settings", key: "nav.settings", icon: SettingsIcon },
];

/** Routes where the immersive bottom bar must not appear */
const EXCLUDED = ["/social/call", "/onboarding", "/admin", "/rooms/join"];
const isRoomSession = (p: string) => /^\/rooms\/(?!join\/)[^/]+/.test(p);

export function BottomNav() {
  const pathname = usePathname();
  const { t } = useT();
  const hidden =
    EXCLUDED.some((e) => pathname.startsWith(e)) || isRoomSession(pathname);

  // Reserve space at the bottom of the page so content isn't hidden behind the bar
  useEffect(() => {
    if (hidden) return;
    document.body.classList.add("has-bottom-nav");
    return () => document.body.classList.remove("has-bottom-nav");
  }, [hidden]);

  if (hidden) return null;

  return (
    <nav
      aria-label={t("nav.primary")}
      className="fixed inset-x-0 bottom-0 z-[var(--z-navigation)] border-t border-border/60 bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around">
        {tabs.map(({ href, key, icon: Icon }) => {
          const active = pathname === href || (href !== "/social" && href !== "/rooms" && pathname.startsWith(href + "/"));
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={`focus-ring relative flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-1 py-2 text-[10px] font-medium transition-colors duration-200 ${
                active ? "text-text" : "text-text-faint hover:text-text-dim"
              }`}
            >
              <span
                className={`flex h-7 w-12 items-center justify-center rounded-full transition-colors duration-200 ${
                  active ? "bg-primary-soft text-primary-light" : ""
                }`}
              >
                <Icon size={19} strokeWidth={active ? 2.2 : 1.7} />
              </span>
              {t(key)}
              {active && <span className="absolute bottom-1 h-1 w-1 rounded-full bg-primary-light" />}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
