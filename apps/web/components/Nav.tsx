"use client";

import Link from "next/link";
import { useAuth } from "@/stores/auth";
import { Button } from "./ui";
import { IncomingCall } from "./IncomingCall";

const links = [
  { href: "/social", label: "Discover" },
  { href: "/social/match", label: "Match" },
  { href: "/rooms", label: "Rooms" },
  { href: "/settings", label: "Settings" },
];

export function Nav() {
  const { user, logout } = useAuth();
  return (
    <>
    {user && <IncomingCall />}
    <nav className="sticky top-0 z-40 border-b border-border bg-bg/80 backdrop-blur">
      <div className="mx-auto flex max-w-6xl items-center justify-between px-4 py-3">
        <Link href="/" className="text-xl font-bold tracking-tight">
          <span className="text-primary-light">V</span>YNK
        </Link>
        {user ? (
          <div className="flex items-center gap-2">
            {links.map((l) => (
              <Link key={l.href} href={l.href} className="rounded-lg px-3 py-1.5 text-sm text-text-dim hover:bg-surface-2 hover:text-text">
                {l.label}
              </Link>
            ))}
            {(user.role === "ADMIN" || user.role === "MODERATOR") && (
              <Link href="/admin" className="rounded-lg px-3 py-1.5 text-sm text-primary-light hover:bg-surface-2">
                Admin
              </Link>
            )}
            <span className="ml-2 text-sm text-text-dim">{user.displayName ?? user.username}</span>
            <Button variant="ghost" onClick={() => void logout()}>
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
    </>
  );
}
