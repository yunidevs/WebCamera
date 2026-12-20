"use client";

import { useEffect, useState } from "react";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface Report {
  id: string;
  category: string;
  description: string;
  status: string;
  createdAt: string;
  reporter?: string;
  reported?: string;
}

const ACTIONS = ["SUSPEND_USER", "WARN_USER", "DISMISS", "ESCALATE"] as const;

export default function AdminCasesPage() {
  const { t } = useT();
  const [reports, setReports] = useState<Report[]>([]);
  const [cases, setCases] = useState<{ id: string; reportId?: string; status: string; priority: string }[]>([]);
  const [msg, setMsg] = useState("");

  const load = () => {
    api.get<{ items: Report[] }>("/reports/queue?pageSize=50").then((d) => setReports(d.items)).catch(() => {});
    api.get<{ items: { id: string; reportId?: string; status: string; priority: string }[] }>("/admin/cases?pageSize=50").then((d) => setCases(d.items)).catch(() => {});
  };
  useEffect(load, []);

  async function act(caseId: string, action: string) {
    setMsg("");
    try {
      await api.post("/admin/cases/action", { caseId, action });
      setMsg(`${t("admin.actionApplied")} ${action}.`);
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t("common.failed"));
    }
  }

  return (
    <AuthGuard roles={["ADMIN", "MODERATOR"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-5xl px-4 py-8">
          <h1 className="mb-6 font-display text-2xl font-medium">{t("admin.moderation")}</h1>
          {msg && <p className="mb-4 text-sm text-success">{msg}</p>}

          <h2 className="mb-3 font-semibold">{t("admin.reportQueue")}</h2>
          <div className="mb-8 space-y-3">
            {reports.map((r) => (
              <Card key={r.id}>
                <div className="flex items-start justify-between">
                  <div>
                    <p className="font-semibold">{r.category} <span className="text-xs text-text-dim">({r.reported ?? t("common.user").toLowerCase()})</span></p>
                    <p className="mt-1 text-sm text-text-dim">{r.description}</p>
                    <p className="mt-1 text-xs text-text-dim">{new Date(r.createdAt).toLocaleString()} · {r.status}</p>
                  </div>
                </div>
              </Card>
            ))}
            {reports.length === 0 && <Card><p className="text-text-dim">{t("admin.queueEmpty")}</p></Card>}
          </div>

          <h2 className="mb-3 font-semibold">{t("admin.casesTitle")}</h2>
          <div className="space-y-3">
            {cases.map((c) => (
              <Card key={c.id} className="flex items-center justify-between">
                <div>
                  <p className="font-mono text-sm">{c.id.slice(0, 8)}…</p>
                  <p className="text-xs text-text-dim">{c.status} · {t("admin.priority")} {c.priority}</p>
                </div>
                <div className="flex gap-2">
                  {ACTIONS.map((a) => (
                    <Button key={a} variant="secondary" className="px-3 py-1 text-xs" onClick={() => void act(c.id, a)}>{a}</Button>
                  ))}
                </div>
              </Card>
            ))}
            {cases.length === 0 && <Card><p className="text-text-dim">{t("admin.noCases")}</p></Card>}
          </div>
        </main>
      </div>
    </AuthGuard>
  );
}
