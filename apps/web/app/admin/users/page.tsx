"use client";

import { useEffect, useState } from "react";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";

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
      setMsg("Updated.");
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Failed");
    }
  }

  return (
    <AuthGuard roles={["ADMIN"]}>
      <div className="min-h-[100dvh]">
        <Nav />
        <main className="mx-auto max-w-5xl px-4 py-8">
          <h1 className="mb-6 text-2xl font-bold">Users</h1>
          {msg && <p className="mb-4 text-sm text-success">{msg}</p>}
          <Card className="overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-text-dim">
                  <th className="p-3">User</th><th className="p-3">Email</th><th className="p-3">Role</th><th className="p-3">Status</th><th className="p-3">Actions</th>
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
                        <Button variant="danger" className="px-3 py-1 text-xs" onClick={() => void setStatus(u.id, "SUSPENDED")}>Suspend</Button>
                      ) : u.status === "SUSPENDED" ? (
                        <Button variant="secondary" className="px-3 py-1 text-xs" onClick={() => void setStatus(u.id, "ACTIVE")}>Reactivate</Button>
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
