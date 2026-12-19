"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthGuard, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";

interface Metrics { users: number; sessions: number; openReports: number; creditsSold: number }

export default function AdminDashboard() {
  const user = useAuth((s) => s.user);
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user?.role !== "ADMIN" && user?.role !== "MODERATOR") return;
    api.get<Metrics>("/admin/metrics").then(setMetrics).catch((e) => setError(e instanceof ApiError ? e.message : "Forbidden"));
  }, [user?.role]);

  const isStaff = user?.role === "ADMIN" || user?.role === "MODERATOR";

  return (
    <AuthGuard roles={["ADMIN", "MODERATOR"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <h1 className="mb-6 text-2xl font-bold">Admin</h1>
          {error && <Card><p className="text-danger">{error}</p></Card>}
          {metrics && (
            <div className="mb-8 grid gap-4 sm:grid-cols-4">
              {[
                ["Users", metrics.users], ["Sessions", metrics.sessions],
                ["Open reports", metrics.openReports], ["Credits sold", metrics.creditsSold],
              ].map(([label, value]) => (
                <Card key={label as string} className="text-center">
                  <p className="text-3xl font-bold">{value}</p>
                  <p className="text-sm text-text-dim">{label}</p>
                </Card>
              ))}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-3">
            {([
              ["Moderation cases", "/admin/cases"],
              ["Users", "/admin/users"],
              ["Creator approvals", "/admin/creators"],
            ] as [string, string][]).map(([label, href]) => (
              <Link key={href} href={href}>
                <Card className="transition hover:border-primary"><p className="font-semibold">{label}</p></Card>
              </Link>
            ))}
          </div>
          {!isStaff && <p className="mt-4 text-text-dim">You don't have admin access.</p>}
        </main>
      </div>
    </AuthGuard>
  );
}
