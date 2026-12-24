"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { Download, Share, X } from "lucide-react";
import { useT } from "@/lib/i18n";

const DISMISS_KEY = "promeethub-install-dismissed";
const DISMISS_MS = 14 * 24 * 60 * 60 * 1000; // remind again after 2 weeks
const CALL_ROUTES = ["/social/call", "/rooms/join"];
const isRoomSession = (p: string) => /^\/rooms\/(?!join\/)[^/]+/.test(p);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function isStandalone(): boolean {
  if (typeof window === "undefined") return false;
  return (
    window.matchMedia("(display-mode: standalone)").matches ||
    window.matchMedia("(display-mode: fullscreen)").matches ||
    (navigator as { standalone?: boolean }).standalone === true
  );
}

function isIOS(): boolean {
  if (typeof navigator === "undefined") return false;
  const ua = navigator.userAgent;
  return (
    /iPad|iPhone|iPod/.test(ua) ||
    // iPadOS reports as MacIntel; touch points give it away
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1)
  );
}

function wasDismissedRecently(): boolean {
  try {
    const ts = Number(localStorage.getItem(DISMISS_KEY) ?? 0);
    return ts > 0 && Date.now() - ts < DISMISS_MS;
  } catch {
    return false;
  }
}

export function InstallPrompt() {
  const { t } = useT();
  const pathname = usePathname();
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  const [isIos, setIsIos] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (isStandalone() || wasDismissedRecently()) return;
    const ios = isIOS();
    setIsIos(ios);
    // iOS has no beforeinstallprompt — show Share-sheet instructions right away.
    // Android/desktop wait for the browser's install prompt event.
    if (ios) setVisible(true);

    const onPrompt = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
      setVisible(true);
    };
    const onInstalled = () => setVisible(false);
    const onDisplayMode = (e: MediaQueryListEvent) => {
      if (e.matches) setVisible(false);
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const mq = window.matchMedia("(display-mode: standalone)");
    mq.addEventListener("change", onDisplayMode);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
      mq.removeEventListener("change", onDisplayMode);
    };
  }, []);

  function dismiss() {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch { /* private mode */ }
    setVisible(false);
  }

  async function install() {
    if (!deferredPrompt || busy) return;
    setBusy(true);
    try {
      await deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      if (outcome === "accepted") setVisible(false);
    } finally {
      setDeferredPrompt(null);
      setBusy(false);
    }
  }

  // Never interrupt immersive surfaces (calls, room joins)
  if (!visible) return null;
  if (CALL_ROUTES.some((r) => pathname.startsWith(r)) || isRoomSession(pathname)) return null;

  return (
    <aside
      role="dialog"
      aria-label={t("install.title")}
      className="safe-bottom safe-x rise-in fixed inset-x-4 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-40 mx-auto flex max-w-md items-center gap-3.5 rounded-[1.5rem] border border-border bg-surface/95 p-4 shadow-[var(--shadow-lift)] backdrop-blur-xl md:bottom-6 md:left-auto md:right-6 md:mx-0"
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192.png" alt="" className="h-12 w-12 shrink-0 rounded-2xl" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-semibold text-text">{t("install.title")}</p>
        {isIos || !deferredPrompt ? (
          <>
            <p className="mt-0.5 text-xs leading-relaxed text-text-dim">{t("install.iosDesc")}</p>
            <p className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-primary-light">
              <Share size={12} />
              {t("install.iosStep")}
            </p>
          </>
        ) : (
          <p className="mt-0.5 text-xs leading-relaxed text-text-dim">{t("install.desc")}</p>
        )}
      </div>
      {!isIos && deferredPrompt && (
        <button
          onClick={() => void install()}
          disabled={busy}
          className="focus-ring flex min-h-10 shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-white shadow-[0_10px_28px_-10px_rgba(160,48,85,0.8)] transition hover:bg-primary-strong active:scale-95 disabled:opacity-60"
        >
          <Download size={15} />
          {t("install.action")}
        </button>
      )}
      <button
        onClick={dismiss}
        aria-label={t("common.close")}
        className="focus-ring shrink-0 rounded-full p-2 text-text-faint transition hover:bg-surface-2 hover:text-text"
      >
        <X size={16} />
      </button>
    </aside>
  );
}
