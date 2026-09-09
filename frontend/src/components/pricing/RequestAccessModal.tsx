"use client";

import { upgradeMailto } from "@/lib/plan-copy";

export function RequestAccessModal({
  planName,
  onClose,
}: {
  planName: string;
  onClose: () => void;
}) {
  const mailto = upgradeMailto(planName);

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center px-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="upgrade-title"
    >
      <button
        type="button"
        className="absolute inset-0 bg-black/70"
        aria-label="Close"
        onClick={onClose}
      />
      <div className="relative w-full max-w-md rounded-2xl border border-white/[0.1] bg-[#121214] p-6 shadow-2xl">
        <h2 id="upgrade-title" className="text-lg font-semibold text-zinc-50">
          Request beta access
        </h2>
        <p className="mt-3 text-sm leading-relaxed text-zinc-400">
          Paid plans are currently available by request while Publy is in
          beta. There is no checkout yet.
        </p>
        <p className="mt-3 text-sm text-zinc-500">
          Tell us you want the {planName} plan and we will follow up.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href={mailto}
            className="inline-flex h-10 items-center justify-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950 hover:bg-zinc-100"
          >
            Email Publy
          </a>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center justify-center rounded-lg border border-white/[0.1] px-4 text-sm text-zinc-300 hover:bg-white/[0.04]"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
