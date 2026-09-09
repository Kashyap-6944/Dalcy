"use client";

import type { ReactNode } from "react";
import Link from "next/link";

interface MagicUploadShellProps {
  children: ReactNode;
  statusLabel?: string | null;
}

/** Minimal chrome for Magic Upload — no sidebar, no tables. */
export function MagicUploadShell({
  children,
  statusLabel = null,
}: MagicUploadShellProps) {
  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-60" />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <Link href="/" className="flex items-center gap-2.5">
          <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4]">
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
              <path
                d="M3 7h8M7 3l4 4-4 4"
                stroke="white"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
          <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
            Publy
          </span>
        </Link>

        <div className="flex items-center gap-4">
          {statusLabel && (
            <div className="flex items-center gap-2 text-xs text-zinc-500">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[#5b8def]" />
              {statusLabel}
            </div>
          )}
          <Link
            href="/pricing"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-200"
          >
            Pricing
          </Link>
          <Link
            href="/login"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-200"
          >
            Log in
          </Link>
          <Link
            href="/signup"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-200"
          >
            Sign up
          </Link>
          <Link
            href="/dashboard"
            className="text-sm text-zinc-500 transition-colors hover:text-zinc-200"
          >
            Dashboard
          </Link>
        </div>
      </header>

      <main className="relative z-10 flex min-h-[calc(100vh-88px)] items-center justify-center px-6 pb-16">
        {children}
      </main>
    </div>
  );
}
