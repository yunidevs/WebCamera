"use client";

import { create } from "zustand";
import { useCallback } from "react";
import { z } from "zod";
import { es, type TranslationKey } from "./es";
import { en } from "./en";

export type { TranslationKey } from "./es";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";

export type Locale = "es" | "en";
export const LOCALES: Locale[] = ["es", "en"];
export const DEFAULT_LOCALE: Locale = "es";

const DICTS: Record<Locale, Record<TranslationKey, string>> = { es, en };
const STORAGE_KEY = "promeethub-locale";

function readStoredLocale(): Locale {
  if (typeof window === "undefined") return DEFAULT_LOCALE;
  const v = window.localStorage.getItem(STORAGE_KEY);
  return v === "en" || v === "es" ? v : DEFAULT_LOCALE;
}

interface LocaleState {
  locale: Locale;
  /** Change the UI language. Persists locally and syncs to the account profile when logged in. */
  setLocale: (l: Locale) => void;
  /** Apply a locale without writing back to the account (used when the account is the source). */
  applyLocale: (l: Locale) => void;
}

export const useLocaleStore = create<LocaleState>((set, get) => ({
  locale: readStoredLocale(),
  setLocale: (l) => {
    get().applyLocale(l);
    try { window.localStorage.setItem(STORAGE_KEY, l); } catch { /* private mode */ }
    const user = useAuth.getState().user;
    if (user) {
      void api.patch("/profiles/preferences", { locale: l }).catch(() => {});
    }
  },
  applyLocale: (l) => {
    set({ locale: l });
    try { window.localStorage.setItem(STORAGE_KEY, l); } catch { /* private mode */ }
    if (typeof document !== "undefined") document.documentElement.lang = l;
  },
}));

/** Called by the auth store after /auth/me: the account preference wins over local storage. */
export function syncLocaleFromAccount(locale: string | null | undefined) {
  if (locale === "es" || locale === "en") {
    const current = useLocaleStore.getState().locale;
    if (locale !== current) useLocaleStore.getState().applyLocale(locale);
  }
}

/** Initialize <html lang> + localized zod error messages. Call once on mount. */
export function initI18n() {
  const l = useLocaleStore.getState().locale;
  document.documentElement.lang = l;
  z.setErrorMap((issue, ctx) => {
    const dict = DICTS[useLocaleStore.getState().locale] as Record<string, string>;
    const key = `zod.${issue.code}`;
    const custom = dict[key];
    if (custom) {
      // minimal {field}-style interpolation for common params
      return { message: custom };
    }
    return { message: ctx.defaultError };
  });
}

type Vars = Record<string, string | number>;

function translate(locale: Locale, key: TranslationKey, vars?: Vars): string {
  let s = DICTS[locale][key] ?? DICTS[DEFAULT_LOCALE][key] ?? key;
  if (vars) {
    for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
  }
  return s;
}

/** Translation hook. `t("nav.settings")`, `t("rooms.participants", { count: 3 })`. */
export function useT() {
  const locale = useLocaleStore((s) => s.locale);
  const t = useCallback(
    (key: TranslationKey, vars?: Vars) => translate(locale, key, vars),
    [locale]
  );
  return { t, locale };
}
