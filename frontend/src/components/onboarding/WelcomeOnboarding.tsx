"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function WelcomeOnboarding({
  onContinue,
}: {
  onContinue?: () => void;
}) {
  const [step, setStep] = useState<1 | 2>(1);

  if (step === 2) {
    return (
      <div className="mx-auto max-w-lg text-center">
        <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
          Step 2 of 2
        </p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50">
          Upload your project
        </h1>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          Upload a ZIP containing your project. Publy analyzes it, builds it,
          and gives you one link to share.
        </p>
        {onContinue ? (
          <Button className="mt-8" size="lg" onClick={onContinue}>
            Choose a ZIP
            <ArrowRight className="h-4 w-4" />
          </Button>
        ) : (
          <Button className="mt-8" size="lg" href="/publish">
            Continue
            <ArrowRight className="h-4 w-4" />
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-lg text-center">
      <p className="text-xs font-medium uppercase tracking-[0.2em] text-zinc-500">
        Step 1 of 2
      </p>
      <h1 className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">
        Welcome to Publy
      </h1>
      <p className="mt-4 text-base leading-relaxed text-zinc-400">
        Publish your software and share it with one link.
      </p>
      <p className="mt-2 text-sm text-zinc-500">
        No servers to configure. No ports to explain. Just a ZIP, then a URL.
      </p>
      <div className="mt-8 flex flex-col items-center gap-3 sm:flex-row sm:justify-center">
        <Button size="lg" onClick={() => setStep(2)}>
          Get started
          <ArrowRight className="h-4 w-4" />
        </Button>
        <Link
          href="/dashboard"
          className="text-sm text-zinc-500 hover:text-zinc-300"
        >
          Skip for now
        </Link>
      </div>
    </div>
  );
}
