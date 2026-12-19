"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { Compass, Shuffle, Users, Settings as SettingsIcon } from "lucide-react";

const tabs = [
  { href: "/social", label: "Discover", icon: Compass },
  { href: "/social/match", label: "Match", icon: Shuffle },
  { href: "/rooms", label: "Rooms", icon: Users },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
];

/** Routes where the immersive bottom bar must not appear */
const EXCLUDED = ["/social/call", "/onboarding", "/admin", "/rooms/join"];
const isRoomSession = (p: string) => /^\/rooms\/(?!join\/)[^/]+/.test(p);

export function BottomNav() {
  const pathname = usePathname();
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
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-border/70 bg-bg/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
    >
      <div className="mx-auto flex max-w-md items-stretch justify-around">
        {tabs.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || (href !== "/rooms" && pathname.startsWith(href + "/")) || (href === "/rooms" && pathname === "/rooms");
          return (
            <Link
              key={href}
              href={href}
              className={`flex min-h-14 min-w-14 flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10px] font-medium transition ${
                active ? "text-primary-light" : "text-text-dim hover:text-text"
              }`}
            >
              <Icon size={20} strokeWidth={active ? 2.4 : 1.8} />
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
