"use client";

import { motion } from "framer-motion";
import { ArrowRight, Terminal } from "lucide-react";
import { Button } from "@/components/ui/Button";

export function Hero() {
  return (
    <section className="relative overflow-hidden pt-36 pb-24 md:pt-48 md:pb-32">
      <div className="pointer-events-none absolute inset-0 bg-glow" />
      <div className="pointer-events-none absolute inset-0 bg-grid" />

      <div className="relative mx-auto max-w-5xl px-6 text-center">
        <motion.p
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
          className="mb-8 text-xl font-semibold tracking-tight text-zinc-100 md:text-2xl"
        >
          Publy
        </motion.p>

        <motion.h1
          initial={{ opacity: 0, y: 28 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.06, ease: [0.22, 1, 0.36, 1] }}
          className="text-5xl font-semibold tracking-tight text-zinc-50 sm:text-6xl md:text-7xl md:leading-[1.05]"
        >
          Publish software,
          <br />
          <span className="bg-gradient-to-b from-zinc-100 to-zinc-500 bg-clip-text text-transparent">
            not infrastructure.
          </span>
        </motion.h1>

        <motion.p
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.18, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto mt-7 max-w-xl text-lg leading-relaxed text-zinc-400"
        >
          AI made building easy. Shipping is still a cloud degree.
          Publy turns a folder into a live URL.
        </motion.p>

        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, delay: 0.28, ease: [0.22, 1, 0.36, 1] }}
          className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row"
        >
          <Button href="/publish" size="lg">
            Publish App
            <ArrowRight className="h-4 w-4" />
          </Button>
          <Button href="#cli" variant="secondary" size="lg">
            <Terminal className="h-4 w-4" />
            See the CLI
          </Button>
        </motion.div>
      </div>
    </section>
  );
}
