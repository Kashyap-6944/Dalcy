"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { FormEvent, useState } from "react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { AuthShell, Field } from "@/components/auth/AuthForm";
import { Button } from "@/components/ui/Button";
import { useSignup } from "@/hooks/useAuth";

export default function SignupPage() {
  return (
    <AuthShell
      title="Create your Publy account"
      subtitle="Publish software as easily as sharing a Google Doc."
    >
      <SignupForm />
    </AuthShell>
  );
}

function SignupForm() {
  const router = useRouter();
  const signup = useSignup();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    try {
      await signup.mutateAsync({ name, email, password });
      router.replace("/publish?welcome=1");
    } catch (err) {
      setError(getApiErrorMessage(err));
    }
  }

  return (
    <form onSubmit={(event) => void onSubmit(event)} className="space-y-4">
      <Field
        label="Name"
        type="text"
        autoComplete="name"
        value={name}
        onChange={setName}
      />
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
        autoComplete="new-password"
        value={password}
        onChange={setPassword}
      />
      <p className="text-xs text-zinc-500">At least 8 characters.</p>
      {error && <p className="text-sm text-red-300">{error}</p>}
      <Button type="submit" disabled={signup.isPending} className="w-full">
        {signup.isPending ? "Creating account…" : "Sign up"}
      </Button>
      <p className="text-center text-sm text-zinc-500">
        Already have an account?{" "}
        <Link href="/login" className="text-zinc-200 hover:text-white">
          Log in
        </Link>
      </p>
    </form>
  );
}
