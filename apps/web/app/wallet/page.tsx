"use client";

import { useEffect, useState } from "react";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api } from "@/lib/api";

interface Package {
  id: string;
  credits: number;
  priceUsdCents: number;
  label: string;
}

interface Txn {
  id: string;
  type: string;
  amount: number;
  balanceAfter: number;
  status: string;
  createdAt: string;
  reference?: string | null;
}

export default function WalletPage() {
  const [balance, setBalance] = useState<number | null>(null);
  const [pending, setPending] = useState(0);
  const [packages, setPackages] = useState<Package[]>([]);
  const [mode, setMode] = useState("demo");
  const [txns, setTxns] = useState<Txn[]>([]);
  const [tab, setTab] = useState<"buy" | "history">("buy");
  const [msg, setMsg] = useState("");

  const load = () => {
    api.get<{ wallet: { balance: number; pending: number } }>("/wallet").then((d) => { setBalance(d.wallet.balance); setPending(d.wallet.pending); }).catch(() => {});
    api.get<{ packages: Package[]; mode: string }>("/payments/packages").then((d) => { setPackages(d.packages); setMode(d.mode); }).catch(() => {});
    api.get<{ items: Txn[] }>("/wallet/transactions?pageSize=50").then((d) => setTxns(d.items)).catch(() => {});
  };

  useEffect(load, []);

  async function buy(pkgId: string) {
    setMsg("");
    try {
      await api.post("/payments/purchase", { packageId: pkgId });
      setMsg("Credits added (demo mode).");
      load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Purchase failed");
    }
  }

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto max-w-4xl px-4 py-8">
          <div className="mb-6 flex items-center justify-between">
            <h1 className="text-2xl font-bold">Wallet</h1>
            <div className="flex gap-4 text-sm">
              <span className="text-text-dim">Balance</span>
              <span className="text-xl font-bold text-primary-light">{balance ?? "—"} credits</span>
              {pending > 0 && <span className="text-text-dim">({pending} reserved)</span>}
            </div>
          </div>

          <div className="mb-4 flex gap-2">
            <button onClick={() => setTab("buy")} className={`rounded-lg px-4 py-2 text-sm ${tab === "buy" ? "bg-primary text-white" : "border border-border"}`}>Buy credits</button>
            <button onClick={() => setTab("history")} className={`rounded-lg px-4 py-2 text-sm ${tab === "history" ? "bg-primary text-white" : "border border-border"}`}>History</button>
          </div>

          {msg && <p className="mb-4 text-sm text-success">{msg}</p>}

          {tab === "buy" ? (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {packages.map((p) => (
                <Card key={p.id} className="text-center">
                  <p className="text-3xl font-bold">{p.credits}</p>
                  <p className="text-sm text-text-dim">credits</p>
                  <p className="mt-2 font-semibold">${(p.priceUsdCents / 100).toFixed(2)}</p>
                  <Button className="mt-4 w-full" onClick={() => void buy(p.id)}>Buy</Button>
                </Card>
              ))}
            </div>
          ) : (
            <Card className="overflow-x-auto p-0">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-border text-left text-text-dim">
                    <th className="p-3">Type</th><th className="p-3">Amount</th><th className="p-3">Balance after</th><th className="p-3">Status</th><th className="p-3">Date</th>
                  </tr>
                </thead>
                <tbody>
                  {txns.map((t) => (
                    <tr key={t.id} className="border-b border-border/50">
                      <td className="p-3">{t.type}</td>
                      <td className={`p-3 font-mono ${t.amount >= 0 ? "text-success" : "text-danger"}`}>{t.amount > 0 ? `+${t.amount}` : t.amount}</td>
                      <td className="p-3 font-mono">{t.balanceAfter}</td>
                      <td className="p-3">{t.status}</td>
                      <td className="p-3 text-text-dim">{new Date(t.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                  {txns.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-text-dim">No transactions yet.</td></tr>}
                </tbody>
              </table>
            </Card>
          )}
          {mode === "demo" && <p className="mt-4 text-xs text-text-dim">Demo mode — no real payments are processed.</p>}
        </main>
      </div>
    </AuthGuard>
  );
}
