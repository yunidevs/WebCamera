"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { registerSchema, type RegisterInput } from "@vynk/validation";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";

export default function RegisterPage() {
  const router = useRouter();
  const fetchMe = useAuth((s) => s.fetchMe);
  const [error, setError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<RegisterInput>({
    resolver: zodResolver(registerSchema),
    defaultValues: { acceptTerms: true as never },
  });

  async function onSubmit(data: RegisterInput) {
    setError("");
    try {
      await api.post("/auth/register", data);
      await fetchMe();
      router.replace("/onboarding");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Registration failed");
    }
  }

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
        <Card className="w-full">
          <h1 className="mb-6 text-2xl font-bold">Create your account</h1>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Field label="Display name" error={errors.displayName?.message}>
              <Input {...register("displayName")} placeholder="How you'll appear" />
            </Field>
            <Field label="Username" error={errors.username?.message}>
              <Input {...register("username")} placeholder="unique_handle" />
            </Field>
            <Field label="Email" error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...register("email")} />
            </Field>
            <Field label="Date of birth" error={errors.dateOfBirth?.message}>
              <Input type="date" {...register("dateOfBirth")} />
            </Field>
            <Field label="Password (min 8 chars)" error={errors.password?.message}>
              <Input type="password" autoComplete="new-password" {...register("password")} />
            </Field>
            <label className="flex items-start gap-2 text-sm text-text-dim">
              <input type="checkbox" className="mt-1" {...register("acceptTerms")} />
              I am 18+ and accept the Terms of Service and Privacy Policy
              {errors.acceptTerms && <span className="text-danger">{errors.acceptTerms.message}</span>}
            </label>
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Creating…" : "Sign up"}
            </Button>
          </form>
          <p className="mt-4 text-center text-sm text-text-dim">
            Already have an account? <Link href="/login" className="text-primary-light hover:underline">Log in</Link>
          </p>
        </Card>
      </main>
    </div>
  );
}
