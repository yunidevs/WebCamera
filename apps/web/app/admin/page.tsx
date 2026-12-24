"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AuthGuard, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { useT } from "@/lib/i18n";

interface Metrics {
  users: number; sessions: number; openReports: number; creditsSold: number;
  coinsConsumed: number; minutesBilled: number; callCreditsBilled: number;
  purchaseCount: number; averageTicketUsdCents: number;
  revenueTodayUsdCents: number; revenue7dUsdCents: number;
  revenueMonthUsdCents: number; revenueTotalUsdCents: number;
  refunds: number; chargebacks: number;
}

export default function AdminDashboard() {
  const user = useAuth((s) => s.user);
  const { t } = useT();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (user?.role !== "ADMIN" && user?.role !== "MODERATOR") return;
    api.get<Metrics>("/admin/metrics").then(setMetrics).catch((e) => setError(e instanceof ApiError ? e.message : t("admin.forbidden")));
  }, [user?.role]);

  const isStaff = user?.role === "ADMIN" || user?.role === "MODERATOR";

  return (
    <AuthGuard roles={["ADMIN", "MODERATOR"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <h1 className="mb-6 font-display text-2xl font-medium">{t("admin.title")}</h1>
          {error && <Card><p className="text-danger">{error}</p></Card>}
          {metrics && (
            <div className="mb-8 grid gap-4 sm:grid-cols-4">
              {[
                  ["Usuarios", metrics.users], ["Compras", metrics.purchaseCount],
                  ["Créditos vendidos", metrics.creditsSold], ["Créditos consumidos", metrics.coinsConsumed],
                  ["Sesiones", metrics.sessions], ["Reportes abiertos", metrics.openReports],
                  ["Minutos facturados", metrics.minutesBilled], ["Créditos facturados", metrics.callCreditsBilled],
                  ["Ingresos hoy", `$${(metrics.revenueTodayUsdCents / 100).toFixed(2)}`],
                  ["Ingresos 7 días", `$${(metrics.revenue7dUsdCents / 100).toFixed(2)}`],
                  ["Ingresos mes", `$${(metrics.revenueMonthUsdCents / 100).toFixed(2)}`],
                  ["Ingresos totales", `$${(metrics.revenueTotalUsdCents / 100).toFixed(2)}`],
              ].map(([label, value]) => (
                <Card key={label as string} className="text-center">
                  <p className="text-3xl font-bold">{value}</p>
                  <p className="text-sm text-text-dim">{label}</p>
                </Card>
              ))}
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {([
              [t("admin.cases"), "/admin/cases"],
              [t("admin.users"), "/admin/users"],
              [t("admin.creatorApprovals"), "/admin/creators"],
              [t("admin.orders"), "/admin/orders"],
            ] as [string, string][]).map(([label, href]) => (
              <Link key={href} href={href}>
                <Card className="transition hover:border-primary"><p className="font-semibold">{label}</p></Card>
              </Link>
            ))}
          </div>
          {!isStaff && <p className="mt-4 text-text-dim">{t("admin.noAccess")}</p>}
        </main>
      </div>
    </AuthGuard>
  );
}
