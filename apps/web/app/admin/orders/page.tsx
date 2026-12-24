"use client";

import { useCallback, useEffect, useState } from "react";
import { AuthGuard, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useT, type TranslationKey } from "@/lib/i18n";

interface OrderRow {
  id: string;
  status: string;
  credits: number;
  amountUsdCents: number;
  provider: string;
  packageId: string;
  createdAt: string;
  completedAt?: string | null;
  user?: { email?: string | null; profile?: { username?: string | null; displayName?: string | null } | null } | null;
}

const STATUS_KEYS: Record<string, TranslationKey> = {
  PENDING: "coins.statusPending",
  COMPLETED: "coins.statusCompleted",
  FAILED: "coins.statusFailed",
  REFUNDED: "coins.statusRefunded",
  CHARGEBACK: "coins.statusChargeback",
  EXPIRED: "coins.statusExpired",
  CANCELLED: "coins.statusCancelled",
};

export default function AdminOrdersPage() {
  const { t, locale } = useT();
  const [orders, setOrders] = useState<OrderRow[]>([]);
  const [providerFilter, setProviderFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [msg, setMsg] = useState("");

  const load = useCallback(() => {
    const params = new URLSearchParams();
    if (providerFilter) params.set("provider", providerFilter);
    if (statusFilter) params.set("status", statusFilter);
    api.get<{ items: OrderRow[] }>(`/payments/admin/orders?${params.toString()}`)
      .then((d) => setOrders(d.items))
      .catch(() => setMsg(t("coins.loadError")));
  }, [providerFilter, statusFilter, t]);

  useEffect(load, [load]);

  const money = (cents: number) =>
    new Intl.NumberFormat(locale === "es" ? "es-UY" : "en-US", { style: "currency", currency: "USD" }).format(cents / 100);

  return (
    <AuthGuard roles={["ADMIN"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 py-8">
          <h1 className="mb-2 font-display text-2xl font-medium">{t("admin.orders")}</h1>
          <p className="mb-6 text-sm text-text-dim">{t("admin.ordersHint")}</p>
          {msg && <p className="mb-4 text-sm text-danger">{msg}</p>}

          <div className="mb-4 flex flex-wrap gap-2">
            <select
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value)}
              className="focus-ring rounded-full border border-border bg-surface px-4 py-2 text-sm"
              aria-label={t("admin.method")}
            >
              <option value="">{t("admin.allMethods")}</option>
              <option value="mercadopago">Mercado Pago</option>
              <option value="cash">{t("coins.methodCashShort")}</option>
              <option value="demo">Demo</option>
            </select>
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="focus-ring rounded-full border border-border bg-surface px-4 py-2 text-sm"
              aria-label={t("admin.orderStatus")}
            >
              <option value="">{t("admin.allStatuses")}</option>
              {["PENDING", "COMPLETED", "FAILED", "REFUNDED", "CHARGEBACK", "EXPIRED", "CANCELLED"].map((s) => (
                <option key={s} value={s}>{t(STATUS_KEYS[s] ?? "coins.statusPending")}</option>
              ))}
            </select>
          </div>

          <Card className="overflow-x-auto !p-0">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-border text-left text-text-dim">
                  <th className="px-4 py-3 font-medium">{t("admin.orderId")}</th>
                  <th className="px-4 py-3 font-medium">{t("admin.customer")}</th>
                  <th className="px-4 py-3 font-medium">{t("admin.method")}</th>
                  <th className="px-4 py-3 font-medium">{t("coins.amount")}</th>
                  <th className="px-4 py-3 font-medium">{t("admin.total")}</th>
                  <th className="px-4 py-3 font-medium">{t("admin.orderStatus")}</th>
                  <th className="px-4 py-3 font-medium">{t("admin.date")}</th>
                </tr>
              </thead>
              <tbody>
                {orders.length === 0 && (
                  <tr><td colSpan={7} className="px-4 py-8 text-center text-text-dim">{t("admin.noOrders")}</td></tr>
                )}
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-border/60 last:border-0">
                    <td className="px-4 py-3 font-mono text-xs text-text-dim">{o.id.slice(0, 8)}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium">{o.user?.profile?.displayName ?? o.user?.profile?.username ?? "—"}</p>
                      <p className="text-xs text-text-dim">{o.user?.email ?? ""}</p>
                    </td>
                    <td className="px-4 py-3">{o.provider === "cash" ? t("coins.methodCashShort") : o.provider === "mercadopago" ? "Mercado Pago" : o.provider}</td>
                    <td className="px-4 py-3">{o.credits}</td>
                    <td className="px-4 py-3">{money(o.amountUsdCents)}</td>
                    <td className="px-4 py-3">
                      <span className={o.status === "COMPLETED" ? "text-success" : o.status === "PENDING" ? "text-warning" : "text-danger"}>
                        {t(STATUS_KEYS[o.status] ?? "coins.statusPending")}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-xs text-text-dim">{new Date(o.createdAt).toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </main>
      </div>
    </AuthGuard>
  );
}
