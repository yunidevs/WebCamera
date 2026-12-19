"use client";

import { useState } from "react";
import { api } from "@/lib/api";
import { Button, Field, Input } from "@/components/ui";
import type { ReportCategory } from "@vynk/types";

const CATEGORIES: { value: ReportCategory; label: string }[] = [
  { value: "HARASSMENT", label: "Harassment" },
  { value: "SPAM", label: "Spam" },
  { value: "INAPPROPRIATE_CONTENT", label: "Inappropriate content" },
  { value: "FRAUD", label: "Fraud" },
  { value: "UNDERAGE", label: "Underage user" },
  { value: "OTHER", label: "Other" },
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
      setError(e instanceof Error ? e.message : "Failed to submit report");
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-0 sm:items-center sm:p-4" onClick={onClose}>
      <div className="safe-y safe-x max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-border bg-surface p-5 sm:rounded-2xl sm:p-6" onClick={(e) => e.stopPropagation()}>
        {done ? (
          <>
            <h2 className="text-xl font-bold">Report submitted</h2>
            <p className="mt-2 text-sm text-text-dim">Our moderation team will review it shortly.</p>
            <Button className="mt-4 w-full" onClick={onClose}>Close</Button>
          </>
        ) : (
          <>
            <h2 className="text-xl font-bold">Report user</h2>
            <div className="mt-4 space-y-4">
              <Field label="Category">
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as ReportCategory)}
                  className="w-full rounded-xl border border-border bg-surface-2 px-4 py-2.5"
                >
                  {CATEGORIES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
                </select>
              </Field>
              <Field label="Describe what happened (min 10 chars)">
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={4}
                  className="w-full rounded-xl border border-border bg-surface-2 px-4 py-2.5"
                />
              </Field>
              {error && <p className="text-sm text-danger">{error}</p>}
              <div className="flex gap-3">
                <Button variant="secondary" className="flex-1" onClick={onClose}>Cancel</Button>
                <Button className="flex-1" onClick={() => void submit()} disabled={description.length < 10}>Submit</Button>
              </div>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
