"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { useCurrentUser } from "@/hooks/useAuth";

export function Navbar() {
  const userQuery = useCurrentUser();
  const user = userQuery.data;

  return (
    <motion.header
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="fixed top-0 inset-x-0 z-50"
    >
      <div className="mx-auto max-w-6xl px-6 py-4">
        <nav className="flex items-center justify-between rounded-2xl border border-white/[0.06] bg-[#0e0e10]/70 px-4 py-2.5 backdrop-blur-xl">
          <Link href="/" className="flex items-center gap-2.5 group">
            <div className="relative flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4] shadow-[0_0_20px_-4px_rgba(91,141,239,0.6)]">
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

          <div className="hidden items-center gap-8 md:flex">
            <Link
              href="/#shift"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              The shift
            </Link>
            <Link
              href="/pricing"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              Pricing
            </Link>
            <Link
              href="/#cli"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              CLI
            </Link>
            <Link
              href="/#faq"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              FAQ
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link
              href="/pricing"
              className="mr-1 text-sm text-zinc-400 transition-colors hover:text-zinc-100 md:hidden"
            >
              Pricing
            </Link>
            {user ? (
              <>
                <Button
                  href="/publish"
                  variant="ghost"
                  size="sm"
                  className="hidden sm:inline-flex"
                >
                  Publish
                </Button>
                <Button href="/dashboard" size="sm">
                  Dashboard
                </Button>
              </>
            ) : (
              <>
                <Button
                  href="/login"
                  variant="ghost"
                  size="sm"
                  className="hidden sm:inline-flex"
                >
                  Log in
                </Button>
                <Button href="/signup" size="sm">
                  Get early access
                </Button>
              </>
            )}
          </div>
        </nav>
      </div>
    </motion.header>
  );
}
