"use client";

import Link from "next/link";
import { AnimatePresence, motion } from "framer-motion";
import { hoverLift, transition } from "@/lib/publishing-motion";

interface PublishingFooterProps {
  detail?: string | null;
}

export function PublishingFooter({ detail = null }: PublishingFooterProps) {
  return (
    <motion.footer
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ ...transition.slow, delay: 0.12 }}
      className="mt-12 text-center"
    >
      <div className="relative mx-auto mb-4 h-4 max-w-md">
        <AnimatePresence mode="wait">
          {detail ? (
            <motion.p
              key={detail}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={transition.fast}
              className="truncate font-mono text-[11px] text-zinc-600"
            >
              {detail}
            </motion.p>
          ) : null}
        </AnimatePresence>
      </div>
      <p className="text-xs text-zinc-600">
        Publy is handling infrastructure for you.
      </p>
      <motion.div whileHover={hoverLift} className="inline-block">
        <Link
          href="/dashboard"
          className="mt-3 inline-block text-xs text-zinc-500 transition-colors duration-200 hover:text-zinc-300"
        >
          Open dashboard
        </Link>
      </motion.div>
    </motion.footer>
  );
}
