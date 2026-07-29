"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { motion, useInView } from "framer-motion";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { Terminal } from "@/components/cli/Terminal";

export function CinematicCli() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-80px" });
  const router = useRouter();
  const [transitioning, setTransitioning] = useState(false);

  const onOpenApp = useCallback(
    (path: string) => {
      setTransitioning(true);
      setTimeout(() => router.push(path), 900);
    },
    [router]
  );

  return (
    <section id="cli" className="relative py-24 md:py-36">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_50%_40%,rgba(91,141,239,0.12),transparent)]" />

      <div className="relative mx-auto max-w-5xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6 }}
          className="mx-auto mb-12 max-w-2xl text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            One command.
          </h2>
          <p className="mt-5 text-lg text-zinc-400">
            <code className="rounded bg-white/[0.06] px-2 py-0.5 font-mono text-[15px] text-zinc-300">
              publy publish
            </code>
            {" "}
            — from your project folder to a live URL.
          </p>
        </motion.div>

        <div ref={ref} className="relative min-h-[420px]">
          <div className="pointer-events-none absolute -inset-6 rounded-[28px] bg-gradient-to-b from-[#5b8def]/20 via-transparent to-transparent blur-2xl md:-inset-10" />
          {inView && (
            <motion.div
              initial={{ opacity: 0, y: 28, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
              className="relative"
            >
              <Terminal
                autoCommand="publy publish ./runlet"
                onOpenApp={onOpenApp}
              />
            </motion.div>
          )}
        </div>

        <p className="mt-8 text-center text-sm text-zinc-500">
          Prefer a full-screen demo?{" "}
          <Link
            href="/cli"
            className="inline-flex items-center gap-1 text-zinc-300 transition-colors hover:text-white"
          >
            Open CLI playground
            <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
        </p>
      </div>

      {transitioning && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#070708]/90 backdrop-blur-sm">
          <p className="font-mono text-sm text-[#3dd68c]">
            Opening runlet.publy.app…
          </p>
        </div>
      )}
    </section>
  );
}
