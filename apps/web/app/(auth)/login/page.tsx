"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { loginSchema, type LoginInput } from "@vynk/validation";
import { api } from "@/lib/api";
import { useAuth } from "@/stores/auth";
import { Button, Card, Field, Input } from "@/components/ui";
import { Nav } from "@/components/Nav";

export default function LoginPage() {
  const router = useRouter();
  const fetchMe = useAuth((s) => s.fetchMe);
  const [error, setError] = useState("");
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
  });

  async function onSubmit(data: LoginInput) {
    setError("");
    try {
      await api.post("/auth/login", data);
      await fetchMe();
      router.replace("/social");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Login failed");
    }
  }

  return (
    <div className="min-h-screen">
      <Nav />
      <main className="mx-auto flex max-w-md flex-col items-center px-4 py-16">
        <Card className="w-full">
          <h1 className="mb-6 text-2xl font-bold">Welcome back</h1>
          <form onSubmit={handleSubmit(onSubmit)} className="space-y-4">
            <Field label="Email" error={errors.email?.message}>
              <Input type="email" autoComplete="email" {...register("email")} />
            </Field>
            <Field label="Password" error={errors.password?.message}>
              <Input type="password" autoComplete="current-password" {...register("password")} />
            </Field>
            {error && <p className="text-sm text-danger">{error}</p>}
            <Button type="submit" className="w-full" disabled={isSubmitting}>
              {isSubmitting ? "Logging in…" : "Log in"}
            </Button>
          </form>
          <div className="mt-4 flex justify-between text-sm">
            <Link href="/forgot-password" className="text-primary-light hover:underline">Forgot password?</Link>
            <Link href="/register" className="text-text-dim hover:text-text">Create account</Link>
          </div>
        </Card>
      </main>
    </div>
  );
}
