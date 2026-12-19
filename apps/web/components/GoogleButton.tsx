"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";

declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (cfg: {
            client_id: string;
            callback: (resp: { credential: string }) => void;
          }) => void;
          renderButton: (
            el: HTMLElement,
            opts: Record<string, unknown>
          ) => void;
        };
      };
    };
  }
}

const CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
let scriptPromise: Promise<void> | null = null;

function loadGoogleScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://accounts.google.com/gsi/client";
      s.async = true;
      s.defer = true;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error("Failed to load Google script"));
      document.head.appendChild(s);
    });
  }
  return scriptPromise;
}

export function GoogleButton({ onError }: { onError?: (msg: string) => void }) {
  const router = useRouter();
  const setUser = useAuth((s) => s.setUser);
  const btnRef = useRef<HTMLDivElement>(null);
  const submittingRef = useRef(false);
  const [state, setState] = useState<"loading" | "ready" | "unconfigured" | "error">("loading");

  useEffect(() => {
    if (!CLIENT_ID) {
      setState("unconfigured");
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        await loadGoogleScript();
        if (cancelled || !btnRef.current || !window.google) return;
        const btnWidth = Math.min(320, Math.max(200, window.innerWidth - 48));
        window.google.accounts.id.initialize({
          client_id: CLIENT_ID,
          callback: async (resp) => {
            if (submittingRef.current) return; // guard against duplicate credential callbacks
            submittingRef.current = true;
            setState("loading");
            try {
              const { user } = await api.post<{ user: Parameters<typeof setUser>[0] }>(
                "/auth/google",
                { credential: resp.credential }
              );
              setUser(user ?? null);
              if (user && !user.onboardingCompleted) {
                router.replace("/onboarding");
              } else {
                router.replace("/social");
              }
            } catch (e) {
              submittingRef.current = false;
              setState("ready");
              onError?.(e instanceof Error ? e.message : "Google sign-in failed");
            }
          },
        });
        window.google.accounts.id.renderButton(btnRef.current, {
          theme: "filled_black",
          size: "large",
          shape: "pill",
          width: btnWidth,
          text: "continue_with",
        });
        if (!cancelled) setState("ready");
      } catch {
        if (!cancelled) setState("error");
        onError?.("Could not load Google sign-in. Check your connection.");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (state === "unconfigured") {
    return (
      <div className="rounded-xl border border-border bg-surface-2 p-4 text-center text-sm text-text-dim">
        Google sign-in is not configured yet.{" "}
        <span className="text-text">Set NEXT_PUBLIC_GOOGLE_CLIENT_ID</span> to enable it.
      </div>
    );
  }
  if (state === "error") {
    return (
      <button
        onClick={() => window.location.reload()}
        className="w-full rounded-full bg-surface-2 py-3 text-sm text-text-dim hover:text-text"
      >
        Couldn&apos;t load Google — tap to retry
      </button>
    );
  }
  return (
    <div className="flex justify-center">
      <div ref={btnRef} className={state === "loading" ? "opacity-0" : "opacity-100 transition"} />
      {state === "loading" && (
        <div className="h-11 w-full max-w-[320px] animate-pulse rounded-full bg-surface-2" />
      )}
    </div>
  );
}
