"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  PUBLISHING_STAGES,
  formatEta,
} from "@/lib/publishing-stages";
import { duration, easeOut, transition } from "@/lib/publishing-motion";

interface PublishingHeaderProps {
  applicationName?: string | null;
  fileName?: string | null;
  headline: string;
  activeIndex: number;
  etaMs: number | null;
  failed?: boolean;
  queued?: boolean;
}

export function PublishingHeader({
  applicationName,
  fileName,
  headline,
  activeIndex,
  etaMs,
  failed = false,
  queued = false,
}: PublishingHeaderProps) {
  const label = applicationName || fileName || "your application";
  const etaLabel = failed ? null : queued ? "Waiting in queue" : formatEta(etaMs);
  const progress = Math.min(
    100,
    Math.round(
      ((activeIndex + (failed ? 0 : 0.35)) / PUBLISHING_STAGES.length) * 100,
    ),
  );

  return (
    <div className="mb-10 text-center">
      <motion.p
        initial={{ opacity: 0, y: 4 }}
        animate={{ opacity: 1, y: 0 }}
        transition={transition.base}
        className="text-[11px] font-medium uppercase tracking-[0.22em] text-zinc-500"
      >
        {failed ? "Publishing interrupted" : "Publishing"}
      </motion.p>

      <motion.h1
        initial={{ opacity: 0, y: 6 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...transition.slow, delay: 0.04 }}
        className="mt-3 text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl"
      >
        {failed ? "Something went wrong" : `Publishing ${label}`}
      </motion.h1>

      <div className="relative mt-3 h-5 overflow-hidden">
        <AnimatePresence mode="wait">
          <motion.p
            key={failed ? "failed" : headline}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={transition.fast}
            className="text-sm text-zinc-500"
          >
            {failed
              ? "Your previous live version is unchanged."
              : `${headline} · software going live`}
          </motion.p>
        </AnimatePresence>
      </div>

      {!failed && (
        <div className="mx-auto mt-7 max-w-sm">
          <div className="mb-2 flex items-center justify-between text-[11px] text-zinc-600">
            <AnimatePresence mode="wait">
              <motion.span
                key={progress}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={transition.fast}
              >
                {progress}%
              </motion.span>
            </AnimatePresence>
            <AnimatePresence mode="wait">
              <motion.span
                key={etaLabel ?? "finishing"}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={transition.fast}
              >
                {etaLabel ?? "Finishing up"}
              </motion.span>
            </AnimatePresence>
          </div>

          {/* Determinate progress: width eases over 250ms — no spring overshoot. */}
          <div className="h-1 overflow-hidden rounded-full bg-white/[0.06]">
            <motion.div
              className="h-full origin-left rounded-full bg-gradient-to-r from-[#5b8def] via-[#7aa5f5] to-[#3dd68c]"
              initial={false}
              animate={{ width: `${progress}%` }}
              transition={{ duration: duration.base, ease: easeOut }}
            />
          </div>
        </div>
      )}
    </div>
  );
}
