"use client";

import { useEffect, useState } from "react";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface PendingCreator {
  id: string;
  displayName: string;
  rateTier: string;
  bio?: string | null;
  user?: { id: string; profile?: { username?: string; displayName?: string }; verification?: { status: string } };
}

export default function AdminCreatorsPage() {
  const { t } = useT();
  const [pending, setPending] = useState<PendingCreator[]>([]);
  const [msg, setMsg] = useState("");

  const load = () => {
    api.get<{ items: PendingCreator[] }>("/creators/admin/pending").then((d) => setPending(d.items)).catch(() => {});
  };
  useEffect(load, []);

  async function approve(userId: string) {
    setMsg("");
    try {
      await api.post(`/creators/admin/${userId}/approve`);
      setMsg(t("admin.approved"));
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t("common.failed"));
    }
  }

  return (
    <AuthGuard roles={["ADMIN"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-3xl px-4 py-8">
          <h1 className="mb-6 font-display text-2xl font-medium">{t("admin.creatorApprovals")}</h1>
          {msg && <p className="mb-4 text-sm text-success">{msg}</p>}
          <div className="space-y-3">
            {pending.map((c) => (
              <Card key={c.id} className="flex items-center justify-between">
                <div>
                  <p className="font-semibold">{c.displayName}</p>
                  <p className="text-sm text-text-dim">
                    @{c.user?.profile?.username} · {c.rateTier} · {t("admin.verification")}: {c.user?.verification?.status}
                  </p>
                </div>
                <Button onClick={() => void approve(c.user?.id ?? "")}>{t("admin.approve")}</Button>
              </Card>
            ))}
            {pending.length === 0 && <Card><p className="text-text-dim">{t("admin.noPendingCreators")}</p></Card>}
          </div>
        </main>
      </div>
    </AuthGuard>
  );
}
