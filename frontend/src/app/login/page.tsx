"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { FormEvent, Suspense, useState } from "react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { AuthShell, Field, safeNext } from "@/components/auth/AuthForm";
import { Button } from "@/components/ui/Button";
import { useLogin } from "@/hooks/useAuth";

export default function LoginPage() {
  return (
    <AuthShell
      title="Welcome back"
      subtitle="Log in to publish and manage your software."
    >
      <Suspense>
        <LoginForm />
      </Suspense>
    </AuthShell>
  );
}

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const login = useLogin();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await login.mutateAsync({ email, password });
      router.replace(safeNext(searchParams?.get("next") ?? null));
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="space-y-4">
      <Field
        label="Email"
        type="email"
        autoComplete="email"
        value={email}
        onChange={setEmail}
      />
      <Field
        label="Password"
        type="password"
        autoComplete="current-password"
        value={password}
        onChange={setPassword}
      />
      {error && <p className="text-sm text-red-300">{error}</p>}
      <Button type="submit" disabled={login.isPending} className="w-full">
        {login.isPending ? "Signing in…" : "Log in"}
      </Button>
      <p className="text-center text-sm text-zinc-500">
        New to Publy?{" "}
        <Link href="/signup" className="text-zinc-200 hover:text-white">
          Create an account
        </Link>
      </p>
    </form>
  );
}
