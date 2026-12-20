"use client";

import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { useForm } from "react-hook-form";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";

const schema = z.object({ password: z.string().min(8) });

function ResetForm() {
  const router = useRouter();
  const { t } = useT();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [error, setError] = useState("");
  const { register, handleSubmit, formState: { isSubmitting } } = useForm({ resolver: zodResolver(schema) });

  return (
    <Card className="max-h-[90dvh] w-full overflow-y-auto">
      <h1 className="mb-6 font-display text-2xl font-medium">{t("auth.chooseNewPassword")}</h1>
      <form onSubmit={handleSubmit(async (d) => {
        try {
          await api.post("/auth/reset-password", { token, password: d.password });
          router.replace("/login");
        } catch (e) {
          setError(e instanceof Error ? e.message : t("auth.resetFailed"));
        }
      })} className="space-y-4">
        <Field label={t("auth.newPassword")}>
          <Input type="password" {...register("password")} />
        </Field>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" className="w-full" disabled={isSubmitting || !token}>{t("auth.resetPassword")}</Button>
      </form>
    </Card>
  );
}

export default function ResetPasswordPage() {
  return (
    <div className="min-h-[100dvh]">
      <Nav />
      <main className="safe-y mx-auto flex max-w-md flex-col items-center px-4 py-10 sm:py-16">
        <Suspense><ResetForm /></Suspense>
      </main>
    </div>
  );
}
