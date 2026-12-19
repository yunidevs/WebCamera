"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { LogOut } from "lucide-react";
import { useAuth } from "@/stores/auth";
import { Button } from "./ui";
import { IncomingCall } from "./IncomingCall";
import { BottomNav } from "./BottomNav";

const links = [
  { href: "/social", label: "Discover" },
  { href: "/social/match", label: "Match" },
  { href: "/rooms", label: "Rooms" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const showBottomNav = !!user; // BottomNav self-filters excluded routes
  const isCallRoute = pathname.startsWith("/social/call") || /^\/rooms\/(?!join\/)[^/]+/.test(pathname);

  return (
    <>
    {user && !isCallRoute && <IncomingCall />}
    <nav className="sticky top-0 z-40 border-b border-border bg-bg/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-xl font-bold tracking-tight">
          <span className="text-primary-light">V</span>YNK
        </Link>
        {user ? (
          <div className="flex items-center gap-1 sm:gap-2">
            <div className="hidden items-center gap-2 md:flex">
              {links.map((l) => (
                <Link key={l.href} href={l.href} className="rounded-lg px-3 py-2 text-sm text-text-dim hover:bg-surface-2 hover:text-text">
                  {l.label}
                </Link>
              ))}
              {(user.role === "ADMIN" || user.role === "MODERATOR") && (
                <Link href="/admin" className="rounded-lg px-3 py-2 text-sm text-primary-light hover:bg-surface-2">
                  Admin
                </Link>
              )}
            </div>
            <span className="ml-1 hidden max-w-[10rem] truncate text-sm text-text-dim lg:inline">{user.displayName ?? user.username}</span>
            <button
              onClick={() => void logout()}
              aria-label="Logout"
              className="flex h-11 w-11 items-center justify-center rounded-full text-text-dim transition hover:bg-surface-2 hover:text-text md:hidden"
            >
              <LogOut size={18} />
            </button>
            <Button variant="ghost" className="hidden md:inline-flex" onClick={() => void logout()}>
              Logout
            </Button>
          </div>
        ) : (
          <div className="flex gap-2">
            <Link href="/login"><Button variant="ghost">Sign in</Button></Link>
            <Link href="/register"><Button>Start</Button></Link>
          </div>
        )}
      </div>
    </nav>
    {showBottomNav && !isCallRoute && <BottomNav />}
    </>
  );
}
