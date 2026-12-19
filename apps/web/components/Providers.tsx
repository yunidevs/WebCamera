"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";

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

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
