"use client";

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useAuth } from "@/stores/auth";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: { queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false } },
      })
  );
  const fetchMe = useAuth((s) => s.fetchMe);
  const loading = useAuth((s) => s.loading);

  // Bootstrap session on every full page load/refresh
  useEffect(() => {
    if (loading) void fetchMe();
  }, [fetchMe, loading]);

  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
