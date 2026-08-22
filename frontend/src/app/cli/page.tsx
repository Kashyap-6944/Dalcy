"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import Link from "next/link";
import { Terminal } from "@/components/cli/Terminal";

export default function CliPage() {
  const router = useRouter();
  const [transitioning, setTransitioning] = useState(false);

  const onOpenApp = useCallback(
    (path: string) => {
      setTransitioning(true);
      // Magical beat before route change
      setTimeout(() => {
        router.push(path);
      }, 1100);
    },
    [router]
  );

  return (
    <div className="relative min-h-screen overflow-hidden bg-[#070708]">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-50" />

      <header className="relative z-10 mx-auto flex max-w-5xl items-center justify-between px-6 py-6">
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
        <div className="flex items-center gap-4 text-sm text-zinc-500">
          <Link
            href="/dashboard"
            className="transition-colors hover:text-zinc-300"
          >
            Dashboard
          </Link>
          <span className="hidden sm:inline font-mono text-xs text-zinc-600">
            try: publy status · logs · open
          </span>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-5xl px-6 pb-20 pt-4">
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mb-8 text-center"
        >
          <h1 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">
            From terminal to live URL
          </h1>
          <p className="mt-3 text-zinc-400">
            One command. Zero infrastructure.
          </p>
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 28, scale: 0.98 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          transition={{ duration: 0.65, delay: 0.1, ease: [0.22, 1, 0.36, 1] }}
        >
          <Terminal onOpenApp={onOpenApp} autoCommand="publy publish ./runlet" />
        </motion.div>
      </main>

      {/* Magical transition overlay */}
      <AnimatePresence>
        {transitioning && (
          <motion.div
            className="fixed inset-0 z-50 flex items-center justify-center"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
          >
            <motion.div
              className="absolute inset-0 bg-[#070708]"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.35 }}
            />
            <motion.div
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: [0, 0.9, 0.4] }}
              transition={{ duration: 0.9, times: [0, 0.35, 1] }}
              style={{
                background:
                  "radial-gradient(circle at 50% 50%, rgba(91,141,239,0.45), transparent 55%)",
              }}
            />
            <motion.div
              initial={{ scale: 0.8, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ delay: 0.15, duration: 0.45 }}
              className="relative z-10 text-center"
            >
              <motion.div
                className="mx-auto mb-4 h-12 w-12 rounded-full border-2 border-[#3dd68c]/40 border-t-[#3dd68c]"
                animate={{ rotate: 360 }}
                transition={{ duration: 0.8, ease: "linear", repeat: Infinity }}
              />
              <p className="font-mono text-sm text-[#3dd68c]">
                Opening runlet.publy.app
              </p>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
