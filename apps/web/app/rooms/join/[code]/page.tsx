"use client";

import { use, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AuthGuard, Button, Card } from "@/components/ui";
import { Nav } from "@/components/Nav";
import { api, ApiError } from "@/lib/api";

export default function JoinRoomPage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = use(params);
  const router = useRouter();
  const [error, setError] = useState("");
  const [joining, setJoining] = useState(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const d = await api.post<{ room: { id: string } }>("/rooms/join", { code });
        if (!cancelled) router.replace(`/rooms/${d.room.id}`);
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof ApiError ? e.message : "Could not join room");
          setJoining(false);
        }
      }
    })();
    return () => { cancelled = true; };
  }, [code, router]);

  return (
    <AuthGuard>
      <div className="min-h-screen">
        <Nav />
        <main className="mx-auto flex max-w-md flex-col items-center px-4 py-24 text-center">
          {joining ? (
            <>
              <div className="h-10 w-10 animate-spin rounded-full border-4 border-primary border-t-transparent" />
              <p className="mt-4 text-text-dim">Joining room…</p>
            </>
          ) : (
            <Card>
              <p className="text-danger">{error}</p>
              <Button className="mt-4" onClick={() => router.push("/rooms")}>Back to rooms</Button>
            </Card>
          )}
        </main>
      </div>
    </AuthGuard>
  );
}
