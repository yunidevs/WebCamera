"use client";

import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Card } from "@/components/ui";
import { Nav } from "@/components/Nav";

function VerifyInner() {
  const params = useSearchParams();
  const { t } = useT();
  const [state, setState] = useState<"loading" | "ok" | "fail">("loading");

  useEffect(() => {
    const token = params.get("token");
    if (!token) { setState("fail"); return; }
    api.post("/auth/verify-email", { token }).then(() => setState("ok")).catch(() => setState("fail"));
  }, [params]);

  return (
    <Card className="max-h-[90dvh] w-full overflow-y-auto text-center">
      <h1 className="mb-4 font-display text-2xl font-medium">{t("auth.emailVerification")}</h1>
      {state === "loading" && <p className="text-text-dim">{t("auth.verifying")}</p>}
      {state === "ok" && <p className="text-success">{t("auth.verified")}</p>}
      {state === "fail" && <p className="text-danger">{t("auth.invalidLink")}</p>}
      <Link href="/social" className="mt-4 inline-block text-primary-light hover:underline">{t("auth.continueToProMeetHub")}</Link>
    </Card>
  );
}

export default function VerifyEmailPage() {
  return (
    <div className="min-h-[100dvh]">
      <Nav />
      <main className="safe-y mx-auto flex max-w-md flex-col items-center px-4 py-10 sm:py-16">
        <Suspense><VerifyInner /></Suspense>
      </main>
    </div>
  );
}
