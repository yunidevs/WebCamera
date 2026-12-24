"use client";

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { forgotPasswordSchema } from "@promeethub/validation";
import { api } from "@/lib/api";
import { useT } from "@/lib/i18n";
import { Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";

export default function ForgotPasswordPage() {
  const { t } = useT();
  const [sent, setSent] = useState(false);
  const { register, handleSubmit, formState: { isSubmitting } } = useForm({ resolver: zodResolver(forgotPasswordSchema) });

  return (
    <div className="min-h-[100dvh]">
      <Nav />
      <main className="safe-y mx-auto flex max-w-md flex-col items-center px-4 py-10 sm:py-16">
        <Card className="max-h-[90dvh] w-full overflow-y-auto">
          <h1 className="mb-6 font-display text-2xl font-medium">{t("auth.resetPassword")}</h1>
          {sent ? (
            <p className="text-text-dim">{t("auth.resetSent")}</p>
          ) : (
            <form onSubmit={handleSubmit(async (d) => { await api.post("/auth/forgot-password", d); setSent(true); })} className="space-y-4">
              <Field label={t("common.email")}>
                <Input type="email" {...register("email")} />
              </Field>
              <Button type="submit" className="w-full" disabled={isSubmitting}>{t("auth.sendResetLink")}</Button>
            </form>
          )}
        </Card>
      </main>
    </div>
  );
}
