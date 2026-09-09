"use client";

import { Button } from "@/components/ui/Button";

export function WaitlistCta({ size = "lg" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <Button href="/signup" size={size}>
        Get early access
      </Button>
      <p className="text-xs text-zinc-600">
        Create a free account. Start publishing in minutes.
      </p>
    </div>
  );
}
