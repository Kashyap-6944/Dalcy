"use client";

import type { CSSProperties } from "react";
import { motion } from "framer-motion";
import { PublishingAnimation } from "@/components/publishing/PublishingAnimation";
import { duration, easeOut } from "@/lib/publishing-motion";

/**
 * Loading skeleton for the Publishing Experience.
 * Soft shimmer bars — no spinner, no Material indeterminate circle.
 */
export function PublishingSkeleton() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-[var(--bg)]">
      <PublishingAnimation />

      <main className="relative z-10 mx-auto flex min-h-screen max-w-xl flex-col justify-center px-6 pb-16">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: duration.base, ease: easeOut }}
          className="space-y-8"
        >
          <div className="mx-auto flex max-w-sm flex-col items-center gap-3">
            <Shimmer className="h-2.5 w-20 rounded-full" />
            <Shimmer className="h-8 w-64 max-w-full rounded-lg" />
            <Shimmer className="h-3 w-40 rounded-full" />
            <Shimmer className="mt-4 h-1 w-full max-w-sm rounded-full" />
          </div>

          <div className="rounded-3xl border border-white/[0.07] bg-white/[0.02] px-5 py-7 md:px-8">
            <div className="space-y-5">
              {Array.from({ length: 6 }).map((_, index) => (
                <div
                  key={index}
                  className="grid grid-cols-[36px_1fr] items-center gap-3.5"
                >
                  <Shimmer
                    className="h-8 w-8 rounded-full"
                    delay={index * 0.04}
                  />
                  <Shimmer
                    className="h-3.5 rounded-md"
                    style={{ width: `${52 + ((index * 17) % 36)}%` }}
                    delay={index * 0.04}
                  />
                </div>
              ))}
            </div>
            <Shimmer className="mt-6 h-11 w-full rounded-2xl" delay={0.2} />
          </div>
        </motion.div>
      </main>
    </div>
  );
}

function Shimmer({
  className,
  delay = 0,
  style,
}: {
  className?: string;
  delay?: number;
  style?: CSSProperties;
}) {
  return (
    <motion.div
      className={`relative overflow-hidden bg-white/[0.04] ${className ?? ""}`}
      style={style}
      initial={{ opacity: 0.45 }}
      animate={{ opacity: [0.35, 0.7, 0.35] }}
      transition={{
        duration: 1.6,
        repeat: Infinity,
        ease: "easeInOut",
        delay,
      }}
    >
      <motion.span
        aria-hidden
        className="absolute inset-0 -translate-x-full bg-gradient-to-r from-transparent via-white/[0.06] to-transparent"
        animate={{ x: ["-100%", "100%"] }}
        transition={{
          duration: 1.4,
          repeat: Infinity,
          ease: "linear",
          delay,
        }}
      />
    </motion.div>
  );
}
