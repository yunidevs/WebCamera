"use client";

import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

const DISMISSED_KEY = "promeethub-call-push-dismissed";

function decodeVapidKey(value: string): ArrayBuffer {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const key = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i++) key[i] = binary.charCodeAt(i);
  return buffer;
}

export function CallPushPrompt({ userId }: { userId: string | null }) {
  const { t } = useT();
  const [publicKey, setPublicKey] = useState<string | null>(null);
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!userId || !("serviceWorker" in navigator) || !("Notification" in window) || !("PushManager" in window)) {
      setVisible(false);
      return;
    }
    let cancelled = false;
    api.get<{ publicKey: string | null }>("/calls/push/config").then(async ({ publicKey: key }) => {
      if (cancelled || !key) return;
      setPublicKey(key);
      const registration = await navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" });
      const subscription = await registration.pushManager.getSubscription();
      if (subscription && Notification.permission === "granted") {
        await api.post("/calls/push/subscriptions", subscription.toJSON());
      }
      if (!cancelled) {
        setVisible(Notification.permission === "default"
          && sessionStorage.getItem(`${DISMISSED_KEY}:${userId}`) !== "1");
      }
    }).catch((error: unknown) => {
      console.warn("[push] setup failed:", error);
    });
    return () => { cancelled = true; };
  }, [userId]);

  async function enable() {
    if (!publicKey || busy) return;
    setBusy(true);
    setErrorMessage("");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setVisible(false);
        return;
      }
      const registration = await navigator.serviceWorker.ready;
      const subscription = await registration.pushManager.getSubscription()
        ?? await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: decodeVapidKey(publicKey),
        });
      await api.post("/calls/push/subscriptions", subscription.toJSON());
      setVisible(false);
    } catch (error) {
      console.error("[push] subscription failed:", error);
      setErrorMessage(t("push.failed"));
    } finally {
      setBusy(false);
    }
  }

  function dismiss() {
    if (userId) sessionStorage.setItem(`${DISMISSED_KEY}:${userId}`, "1");
    setVisible(false);
  }

  if (!visible || !publicKey) return null;
  return (
    <aside className="safe-bottom safe-x fixed bottom-4 left-4 z-[var(--z-toast)] flex max-w-sm items-center gap-3 rounded-2xl border border-border bg-surface p-4 shadow-[var(--shadow-lift)]">
      <Bell size={18} className="shrink-0 text-primary-light" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold">{t("push.title")}</p>
        <p className="mt-0.5 text-xs text-text-dim">{t("push.description")}</p>
        {errorMessage && <p role="alert" className="mt-1 text-xs text-danger">{errorMessage}</p>}
      </div>
      <button onClick={() => void enable()} disabled={busy} className="rounded-full bg-primary px-3 py-2 text-xs font-semibold text-white disabled:opacity-60">
        {busy ? "…" : t("push.enable")}
      </button>
      <button onClick={dismiss} aria-label={t("push.dismiss")} className="rounded-full p-1 text-text-faint hover:bg-surface-2">
        <X size={15} />
      </button>
    </aside>
  );
}
