"use client";

import { useEffect, useState } from "react";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";

interface UserRow {
  id: string;
  email: string;
  role: string;
  status: string;
  username?: string;
  displayName?: string;
  createdAt: string;
}

export default function AdminUsersPage() {
  const { t } = useT();
  const [users, setUsers] = useState<UserRow[]>([]);
  const [msg, setMsg] = useState("");

  const load = () => {
    api.get<{ items: UserRow[] }>("/profiles/admin/users?pageSize=100").then((d) => setUsers(d.items)).catch(() => {});
  };
  useEffect(load, []);

  async function setStatus(id: string, status: string) {
    setMsg("");
    try {
      await api.patch(`/admin/users/${id}/status`, { status });
      setMsg(t("admin.updated"));
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : t("common.failed"));
    }
  }

  return (
    <AuthGuard roles={["ADMIN"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-5xl px-4 py-8">
          <h1 className="mb-6 font-display text-2xl font-medium">{t("admin.users")}</h1>
          {msg && <p className="mb-4 text-sm text-success">{msg}</p>}
          <Card className="overflow-x-auto !p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-text-dim">
                  <th className="p-3">{t("admin.user")}</th><th className="p-3">{t("admin.email")}</th><th className="p-3">{t("admin.role")}</th><th className="p-3">{t("admin.status")}</th><th className="p-3">{t("admin.actions")}</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id} className="border-b border-border/50">
                    <td className="p-3">{u.displayName ?? u.username ?? u.id.slice(0, 8)}</td>
                    <td className="p-3">{u.email}</td>
                    <td className="p-3">{u.role}</td>
                    <td className="p-3">{u.status}</td>
                    <td className="p-3">
                      {u.status === "ACTIVE" ? (
                        <Button variant="danger" className="px-3 py-1 text-xs" onClick={() => void setStatus(u.id, "SUSPENDED")}>{t("admin.suspend")}</Button>
                      ) : u.status === "SUSPENDED" ? (
                        <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => void setStatus(u.id, "ACTIVE")}>{t("admin.reactivate")}</Button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </main>
      </div>
    </AuthGuard>
  );
}
