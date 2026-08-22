"use client";

import { Button } from "@/components/ui/Button";
import { waitlistFormHref } from "@/lib/waitlist";

export function WaitlistCta({ size = "lg" }: { size?: "sm" | "md" | "lg" }) {
  return (
    <div className="flex flex-col items-center gap-3">
      <Button href={waitlistFormHref()} size={size}>
        Get early access
      </Button>
      <p className="text-xs text-zinc-600">
        Opens a Google Form. Responses land in your Google account.
      </p>
    </div>
  );
}
