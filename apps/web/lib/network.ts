"use client";

import { create } from "zustand";

const API_URL = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";
const STORAGE_KEY = "promeethub-netmode";

export type NetMode = "good" | "limited" | "extreme";
export type NetOverride = "auto" | NetMode;

interface NetState {
  /** Effective mode after combining signals + override */
  mode: NetMode;
  /** What the auto-detection currently sees (before override) */
  detected: NetMode;
  /** Real-time call stats are authoritative while media is active */
  callSignal: NetMode | null;
  override: NetOverride;
  /** True while a latency probe is in flight */
  probing: boolean;
  setOverride: (o: NetOverride) => void;
  applyDetection: (m: NetMode) => void;
  setCallSignal: (m: NetMode | null) => void;
  setProbing: (p: boolean) => void;
}

function readOverride(): NetOverride {
  if (typeof window === "undefined") return "auto";
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === "good" || v === "limited" || v === "extreme" ? v : "auto";
}

export const useNetStore = create<NetState>((set, get) => ({
  mode: "good",
  detected: "good",
  callSignal: null,
  override: typeof window === "undefined" ? "auto" : readOverride(),
  probing: false,
  setOverride: (o) => {
    try {
      if (o === "auto") window.localStorage.removeItem(STORAGE_KEY);
      else window.localStorage.setItem(STORAGE_KEY, o);
    } catch { /* storage unavailable */ }
    const state = get();
    set({ override: o, mode: o === "auto" ? state.callSignal ?? state.detected : o });
  },
  applyDetection: (m) => {
    const { override, callSignal } = get();
    set({ detected: m, mode: override === "auto" ? callSignal ?? m : override });
  },
  setCallSignal: (m) => set((state) => ({
    callSignal: m,
    mode: state.override === "auto" ? m ?? state.detected : state.override,
  })),
  setProbing: (p) => set({ probing: p }),
}));

/** Effective mode for the current session (SSR-safe default: good). */
export function currentNetMode(): NetMode {
  return useNetStore.getState().mode;
}

interface NetInfoLike {
  effectiveType?: string;
  downlink?: number;
  saveData?: boolean;
  addEventListener?: (type: "change", cb: () => void) => void;
}

function signalMode(): NetMode {
  if (typeof navigator === "undefined") return "good";
  const c = (navigator as Navigator & { connection?: NetInfoLike }).connection;
  if (!c) return "good"; // unsupported browser — rely on probe + call stats
  if (c.saveData) return "limited";
  switch (c.effectiveType) {
    case "slow-2g":
    case "2g":
      return "extreme";
    case "3g":
      return "limited";
    default:
      break;
  }
  if (typeof c.downlink === "number") {
    if (c.downlink < 0.5) return "extreme";
    if (c.downlink < 1.5) return "limited";
  }
  return "good";
}

let probeTimer: ReturnType<typeof setTimeout> | null = null;
let probing = false;

async function probeLatency(): Promise<NetMode> {
  const t0 = performance.now();
  try {
    await fetch(`${API_URL}/api/v1/ping`, { cache: "no-store", credentials: "omit" });
    const rtt = performance.now() - t0;
    if (rtt > 1500) return "extreme";
    if (rtt > 600) return "limited";
    return "good";
  } catch {
    return "extreme"; // unreachable API — assume the worst for media decisions
  }
}

function worst(a: NetMode, b: NetMode): NetMode {
  const rank = { good: 0, limited: 1, extreme: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

async function runDetection() {
  if (probing) return;
  probing = true;
  useNetStore.getState().setProbing(true);
  try {
    const [sig, probe] = await Promise.all([Promise.resolve(signalMode()), probeLatency()]);
    useNetStore.getState().applyDetection(worst(sig, probe));
  } finally {
    probing = false;
    useNetStore.getState().setProbing(false);
  }
}

/**
 * Bootstraps network-quality detection. Safe to call once from a client
 * component (Providers). Re-probes on 'online' and every 5 minutes while the
 * tab is visible — cheap (one tiny request).
 */
export function initNetworkDetection() {
  if (typeof window === "undefined") return;
  void runDetection();
  window.addEventListener("online", () => void runDetection());
  const conn = (navigator as Navigator & { connection?: NetInfoLike }).connection;
  conn?.addEventListener?.("change", () => void runDetection());
  probeTimer = setInterval(() => {
    if (document.visibilityState === "visible") void runDetection();
  }, 5 * 60 * 1000);
}

/** Call-quality driven override used by the WebRTC monitor. */
export function pushCallSignal(mode: NetMode) {
  useNetStore.getState().setCallSignal(mode);
}

export function clearCallSignal() {
  useNetStore.getState().setCallSignal(null);
}
