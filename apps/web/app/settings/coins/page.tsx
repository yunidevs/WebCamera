"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AuthGuard } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { useAuth } from "@/stores/auth";
import { api, ApiError } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface Package {
  id: string;
  credits: number;
  priceUsdCents: number;
  label: string;
  active: boolean;
}

interface Order {
  id: string;
  status: string;
  credits: number;
  amountUsdCents: number;
  provider?: string;
  createdAt: string;
}

const ORDER_STATUS_KEYS: Record<string, "coins.statusPending" | "coins.statusCompleted" | "coins.statusFailed" | "coins.statusRefunded" | "coins.statusChargeback" | "coins.statusExpired" | "coins.statusCancelled"> = {
  PENDING: "coins.statusPending",
  COMPLETED: "coins.statusCompleted",
  FAILED: "coins.statusFailed",
  REFUNDED: "coins.statusRefunded",
  CHARGEBACK: "coins.statusChargeback",
  EXPIRED: "coins.statusExpired",
  CANCELLED: "coins.statusCancelled",
};

function CoinsInner() {
  const user = useAuth((s) => s.user);
  const { t, locale } = useT();
  const params = useSearchParams();
  const [packages, setPackages] = useState<Package[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [mode, setMode] = useState("demo");
  const [buying, setBuying] = useState("");
  const [error, setError] = useState("");
  const [returnNotice, setReturnNotice] = useState<"success" | "pending" | "failed" | null>(null);
  const returnHandled = useRef(false);

  const refresh = () => {
    api.get<{ packages: Package[]; mode: string }>("/payments/packages")
      .then((d) => { setPackages(d.packages); setMode(d.mode); })
      .catch(() => setError(t("coins.loadError")));
    api.get<{ items: Order[] }>("/payments/orders")
      .then((d) => setOrders(d.items))
      .catch(() => {});
  };

  useEffect(refresh, [t]);

  // Checkout return: the provider redirects here with ?payment=success|failure|pending
  // plus its own params — external_reference carries our order id, so we can poll
  // the real order status until the webhook credits the coins.
  useEffect(() => {
    if (returnHandled.current) return;
    const payment = params.get("payment");
    if (!payment) return;
    returnHandled.current = true;
    const collectionStatus = params.get("collection_status") ?? params.get("status") ?? "";
    const orderId = params.get("external_reference");

    if (payment !== "success") {
      setReturnNotice(payment === "pending" ? "pending" : "failed");
      refresh();
      return;
    }

    if (!orderId) {
      setReturnNotice(collectionStatus === "approved" ? "success" : "pending");
      void useAuth.getState().fetchMe();
      refresh();
      return;
    }

    // Poll the order until the webhook settles it (max ~30s)
    setReturnNotice("pending");
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const { order } = await api.get<{ order: { status: string } }>(`/payments/orders/${orderId}`);
        if (order.status === "COMPLETED") {
          clearInterval(timer);
          setReturnNotice("success");
          await useAuth.getState().fetchMe();
          refresh();
        } else if (order.status !== "PENDING" || attempts >= 10) {
          clearInterval(timer);
          setReturnNotice(order.status === "PENDING" ? "pending" : "failed");
          refresh();
        }
      } catch {
        if (attempts >= 10) clearInterval(timer);
      }
    }, 3000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

  async function buy(packageId: string) {
    setBuying(packageId);
    setError("");
    try {
      const d = await api.post<{ checkoutUrl?: string; order: { id: string; status: string } }>("/payments/purchase", { packageId });
      if (d.checkoutUrl) {
        window.location.assign(d.checkoutUrl);
        return;
      }
      if (d.order.status === "COMPLETED") {
        await useAuth.getState().fetchMe();
      }
      refresh();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("coins.purchaseError"));
    } finally {
      setBuying("");
    }
  }

  const sorted = [...packages].sort((a, b) => a.credits - b.credits);

  return (
    <AuthGuard>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-6xl px-4 pb-24 pt-8">
          <div className="mb-8 flex items-end justify-between gap-4">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary-light">{t("coins.eyebrow")}</p>
              <h1 className="mt-2 font-display text-4xl font-medium">{t("coins.title")}</h1>
              <p className="mt-2 max-w-xl text-sm text-text-dim">
                {t("coins.description")}
              </p>
            </div>
            <div className="rounded-2xl border border-primary-light/20 bg-primary-soft px-5 py-3 text-right">
              <p className="text-xs text-text-dim">{t("coins.balance")}</p>
              <p className="font-display text-3xl text-primary-light">{user?.wallet?.balance ?? 0}</p>
            </div>
          </div>

          {returnNotice === "success" && (
            <div className="mb-5 rounded-2xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-emerald-300">
              {t("coins.returnSuccess")}
            </div>
          )}
          {returnNotice === "pending" && (
            <div className="mb-5 rounded-2xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-sm text-amber-200">
              {t("coins.returnPending")}
            </div>
          )}
          {returnNotice === "failed" && (
            <div className="mb-5 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-red-300">
              {t("coins.returnFailed")}
            </div>
          )}
          {mode === "demo" && (
            <div className="mb-5 rounded-2xl border border-amber-400/20 bg-amber-400/5 px-4 py-3 text-sm text-amber-200">
              {t("coins.demoNotice")}
            </div>
          )}
          {error && <p className="mb-5 rounded-2xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-red-300">{error}</p>}

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {sorted.map((pkg, index) => (
              <article
                key={pkg.id}
                className={`relative overflow-hidden rounded-[var(--radius-card)] border p-5 shadow-[var(--shadow-card)] ${
                  index === 2
                    ? "border-primary-light/45 bg-gradient-to-b from-primary-soft to-surface"
                    : "border-border bg-surface"
                }`}
              >
                {index === 2 && (
                  <span className="absolute right-4 top-4 rounded-full bg-primary-strong px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-white">
                    {t("coins.popular")}
                  </span>
                )}
                <p className="text-sm font-semibold text-text-dim">{pkg.label}</p>
                <p className="mt-3 font-display text-5xl text-white">{pkg.credits}</p>
                <p className="mt-1 text-xs text-text-dim">{t("coins.amount")}</p>
                <div className="my-5 h-px bg-border" />
                <p className="text-xl font-bold">
                  {new Intl.NumberFormat(locale === "es" ? "es-UY" : "en-US", { style: "currency", currency: "USD" }).format(pkg.priceUsdCents / 100)}
                  <span className="text-xs font-normal text-text-dim"> {t("coins.usdReference")}</span>
                </p>
                <p className="mt-1 text-xs text-text-dim">
                  {new Intl.NumberFormat(locale === "es" ? "es-UY" : "en-US", { style: "currency", currency: "USD", maximumFractionDigits: 4 }).format(pkg.priceUsdCents / 100 / pkg.credits)} {t("coins.perCoin")}
                </p>
                <button
                  onClick={() => void buy(pkg.id)}
                  disabled={buying === pkg.id}
                  className="focus-ring mt-5 min-h-11 w-full rounded-full bg-primary-strong px-4 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-50"
                >
                  {buying === pkg.id ? t("coins.processing") : t("coins.buy")}
                </button>
              </article>
            ))}
          </div>

          <section className="mt-10">
            <h2 className="mb-4 font-display text-2xl">{t("coins.history")}</h2>
            <div className="overflow-hidden rounded-[var(--radius-card)] border border-border bg-surface">
              {orders.length === 0 ? (
                <p className="p-6 text-sm text-text-dim">{t("coins.noPurchases")}</p>
              ) : (
                orders.map((order) => (
                  <div key={order.id} className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 last:border-0">
                    <div>
                      <p className="text-sm font-semibold">
                        {order.credits} {t("coins.amount")}
                        {order.provider === "cash" && (
                          <span className="ml-2 rounded-full border border-border px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-text-dim">
                            {t("coins.methodCashShort")}
                          </span>
                        )}
                      </p>
                      <p className="mt-1 text-xs text-text-dim">{new Date(order.createdAt).toLocaleString()}</p>
                    </div>
                    <div className="text-right">
                      <p className="text-sm">
                        {new Intl.NumberFormat(locale === "es" ? "es-UY" : "en-US", { style: "currency", currency: "USD" }).format(order.amountUsdCents / 100)}
                      </p>
                      <p className="mt-1 text-xs font-semibold text-primary-light" aria-label={t("coins.purchaseStatus")}>
                        {t(ORDER_STATUS_KEYS[order.status] ?? "coins.statusPending")}
                      </p>
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </main>
      </div>
    </AuthGuard>
  );
}

export default function CoinsPage() {
  return (
    <Suspense>
      <CoinsInner />
    </Suspense>
  );
}
