"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { initNetworkDetection, useNetStore } from "@/lib/network";
import { initI18n } from "@/lib/i18n";
import { getSocket, SOCKET_EVENTS } from "@/lib/socket";
import { CallPushPrompt } from "@/components/CallPushPrompt";
import { InstallPrompt } from "@/components/InstallPrompt";
import { unlockCallAudio } from "@/lib/callTone";

// Refresh the session well before the 15-minute access token expires so the
// user never hits a 401 mid-session. Rotation + the backend reuse window make
// concurrent tabs safe.
const REFRESH_INTERVAL_MS = 10 * 60 * 1000;

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
      })
  );
  const fetchMe = useAuth((s) => s.fetchMe);
  const loading = useAuth((s) => s.loading);
  const userId = useAuth((s) => s.user?.id ?? null);
  const netMode = useNetStore((s) => s.mode);

  // Bootstrap session on every full page load/refresh
  useEffect(() => {
    if (loading) void fetchMe();
  }, [fetchMe, loading]);

  // Keep the session alive while the app is open
  useEffect(() => {
    if (!userId) return;
    const t = setInterval(() => {
      void api.post("/auth/refresh").catch(() => {
        // Failure is handled by the normal 401 → refresh → redirect flow
      });
    }, REFRESH_INTERVAL_MS);
    return () => clearInterval(t);
  }, [userId]);

  // i18n: <html lang> + localized zod error map — once.
  useEffect(() => {
    initI18n();
  }, []);

  useEffect(() => {
    if (!userId) return;
    const socket = getSocket();
    const onWallet = ({ balance, pending }: { balance: number; pending: number }) => {
      const current = useAuth.getState().user;
      if (current) useAuth.getState().setUser({ ...current, wallet: { balance, pending } });
    };
    socket.on(SOCKET_EVENTS.WALLET_UPDATED, onWallet);
    return () => { socket.off(SOCKET_EVENTS.WALLET_UPDATED, onWallet); };
  }, [userId]);

  // Network-quality detection (navigator.connection + latency probe) — once.
  useEffect(() => {
    initNetworkDetection();
  }, []);

  // Expose the effective mode as a data attribute so CSS can shed animations
  // and heavy visuals on constrained links without JS re-renders.
  useEffect(() => {
    document.documentElement.dataset.netMode = netMode;
  }, [netMode]);

  // Service worker for small static assets and call push notifications.
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" })
      .catch((e) => console.warn("[sw] register failed:", e));
  }, []);

  useEffect(() => {
    const unlock = () => { void unlockCallAudio(); };
    window.addEventListener("pointerdown", unlock, { capture: true });
    window.addEventListener("keydown", unlock, { capture: true });
    return () => {
      window.removeEventListener("pointerdown", unlock, { capture: true });
      window.removeEventListener("keydown", unlock, { capture: true });
    };
  }, []);

  return (
    <QueryClientProvider client={client}>
      {children}
      <CallPushPrompt userId={userId} />
      <InstallPrompt />
    </QueryClientProvider>
  );
}
