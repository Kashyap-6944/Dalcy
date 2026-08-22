"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion } from "framer-motion";
import { Button } from "@/components/ui/Button";
import { waitlistFormHref } from "@/lib/waitlist";

export function Navbar() {
  const pathname = usePathname();
  const onProduct = pathname === "/product";

  return (
    <motion.header
      initial={{ opacity: 0, y: -12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="fixed top-0 inset-x-0 z-50"
    >
      <div className="mx-auto max-w-6xl px-6 py-4">
        <nav className="flex items-center justify-between rounded-2xl border border-white/[0.06] bg-[#0e0e10]/70 px-4 py-2.5 backdrop-blur-xl">
          <Link href={onProduct ? "/product" : "/"} className="flex items-center gap-2.5 group">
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
            <a
              href="#shift"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              The shift
            </a>
            <a
              href="#cli"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              CLI
            </a>
            <a
              href="#faq"
              className="text-sm text-zinc-400 transition-colors hover:text-zinc-100"
            >
              FAQ
            </a>
          </div>

          <div className="flex items-center gap-2">
            {onProduct ? (
              <>
                <Button href="/" variant="ghost" size="sm" className="hidden sm:inline-flex">
                  Try demo
                </Button>
                <Button href={waitlistFormHref()} size="sm">
                  Get early access
                </Button>
              </>
            ) : (
              <>
                <Button
                  href="/cli"
                  variant="secondary"
                  size="sm"
                  className="hidden sm:inline-flex"
                >
                  Try CLI
                </Button>
                <Button href="/" size="sm">
                  Publish App
                </Button>
              </>
            )}
          </div>
        </nav>
      </div>
    </motion.header>
  );
}
