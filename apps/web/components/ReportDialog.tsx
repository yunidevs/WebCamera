"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { useT, type TranslationKey } from "@/lib/i18n";
import { Button, Field, Textarea } from "@/components/ui";
import type { ReportCategory } from "@promeethub/types";

const CATEGORIES: { value: ReportCategory; key: TranslationKey }[] = [
  { value: "HARASSMENT", key: "report.harassment" },
  { value: "SPAM", key: "report.spam" },
  { value: "INAPPROPRIATE_CONTENT", key: "report.inappropriate" },
  { value: "FRAUD", key: "report.fraud" },
  { value: "UNDERAGE", key: "report.underage" },
  { value: "OTHER", key: "report.other" },
];

export function ReportDialog({
  open,
  onClose,
  reportedUserId,
  sessionId,
}: {
  open: boolean;
  onClose: () => void;
  reportedUserId: string;
  sessionId?: string;
}) {
  const { t } = useT();
  const [category, setCategory] = useState<ReportCategory>("HARASSMENT");
  const [description, setDescription] = useState("");
  const [done, setDone] = useState(false);
  const [error, setError] = useState("");

  if (!open) return null;

  async function submit() {
    setError("");
    try {
      await api.post("/reports", { reportedUserId, category, description, sessionId });
      setDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("report.failed"));
    }
  }

  return (
    <div className="fixed inset-0 z-[var(--z-overlay)] flex items-end justify-center bg-black/70 backdrop-blur-sm p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="safe-y safe-x rise-in max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-[1.5rem] border border-border bg-surface p-5 shadow-[var(--shadow-lift)] sm:rounded-[var(--radius-card)] sm:p-6" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className="font-display text-xl font-medium">{t("report.submitted")}</h2>
            <p className="mt-2 text-sm text-text-dim">{t("report.reviewSoon")}</p>
            <Button className="mt-4 w-full" onClick={onClose}>{t("common.close")}</Button>
          </>
        ) : (
          <>
            <h2 className="font-display text-xl font-medium">{t("report.title")}</h2>
            <div className="mt-4 space-y-4">
              <Field label={t("report.category")}>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ReportCategory)}
                  className="focus-ring w-full rounded-2xl border border-border bg-surface-2 px-4 py-3 text-base transition-colors hover:border-border-strong focus:border-primary-light/70"
                >
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{t(c.key)}</option>)}
                </select>
              </Field>
              <Field label={t("report.describe")}>
                <Textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                />
              </Field>
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={onClose}>{t("common.cancel")}</Button>
                <Button className="flex-1" onClick={() => void submit()} disabled={description.length < 10}>{t("common.submit")}</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
