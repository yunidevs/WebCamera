"use client";

import { create } from "zustand";
import { api } from "@/lib/api";
import { syncLocaleFromAccount } from "@/lib/i18n";

export interface AuthUser {
  id: string;
  email: string;
  role: "USER" | "CREATOR" | "MODERATOR" | "ADMIN";
  age?: number | null;
  gender?: "MALE" | "FEMALE" | null;
  interestedIn?: ("MALE" | "FEMALE")[];
  onboardingCompleted?: boolean;
  username?: string | null;
  displayName?: string | null;
  avatarUrl?: string | null;
  country?: string | null;
  verification?: { status: string; ageVerified: boolean } | null;
  wallet?: { balance: number; pending: number } | null;
  creatorProfile?: { status: string; isAvailable: boolean; rateTier: string } | null;
  preferences?: { locale?: string | null } | null;
}

interface AuthState {
  user: AuthUser | null;
  loading: boolean;
  fetchMe: () => Promise<void>;
  logout: () => Promise<void>;
  setUser: (u: AuthUser | null) => void;
}

export const useAuth = create<AuthState>((set) => ({
  user: null,
  loading: true,
  setUser: (user) => {
    set({ user, loading: false });
    syncLocaleFromAccount(user?.preferences?.locale);
  },
  fetchMe: async () => {
    try {
      const { user } = await api.get<{ user: AuthUser }>("/auth/me");
      set({ user, loading: false });
      syncLocaleFromAccount(user?.preferences?.locale);
    } catch {
      set({ user: null, loading: false });
    }
  },
  logout: async () => {
    try {
      await api.post("/auth/logout");
    } finally {
      set({ user: null });
    }
  },
}));
