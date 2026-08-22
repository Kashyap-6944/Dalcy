"use client";

import { AnimatePresence, motion } from "framer-motion";
import { Check, LoaderCircle, X } from "lucide-react";
import type { PublishingStageState } from "@/lib/publishing-stages";
import { duration, easeOut, transition } from "@/lib/publishing-motion";

interface PublishingStageProps {
  label: string;
  state: PublishingStageState;
  index: number;
  isLast: boolean;
}

export function PublishingStage({
  label,
  state,
  index,
  isLast,
}: PublishingStageProps) {
  return (
    <motion.li
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{
        ...transition.base,
        delay: Math.min(index * 0.03, 0.18),
      }}
      className="grid grid-cols-[36px_1fr] gap-3.5"
      aria-current={state === "active" ? "step" : undefined}
    >
      <div className="flex flex-col items-center">
        <StageIndicator state={state} />
        {!isLast && (
          <motion.span
            className="my-1.5 w-px flex-1 min-h-7 origin-top"
            initial={false}
            animate={{
              backgroundColor:
                state === "complete"
                  ? "rgba(61, 214, 140, 0.4)"
                  : state === "failed"
                    ? "rgba(248, 113, 113, 0.3)"
                    : "rgba(255, 255, 255, 0.08)",
              scaleY: state === "complete" ? 1 : 0.92,
            }}
            transition={transition.base}
          />
        )}
      </div>

      <div className={isLast ? "pb-0 pt-1" : "pb-6 pt-1"}>
        <div className="flex items-baseline gap-2.5">
          <motion.p
            initial={false}
            animate={{
              color:
                state === "complete"
                  ? "#3dd68c"
                  : state === "active"
                    ? "#fafafa"
                    : state === "failed"
                      ? "#fca5a5"
                      : "#52525b",
            }}
            transition={transition.base}
            className="text-[15px] font-medium tracking-tight"
          >
            {label}
          </motion.p>

          <AnimatePresence mode="wait">
            {state === "active" && (
              <motion.span
                key="live"
                initial={{ opacity: 0 }}
                animate={{ opacity: [0.4, 1, 0.4] }}
                exit={{ opacity: 0 }}
                transition={{
                  opacity: {
                    duration: 1.4,
                    repeat: Infinity,
                    ease: "easeInOut",
                  },
                }}
                className="text-[11px] font-medium uppercase tracking-[0.14em] text-[#5b8def]"
              >
                live
              </motion.span>
            )}

            {state === "complete" && (
              <motion.span
                key="done"
                initial={{ opacity: 0, x: -4 }}
                animate={{ opacity: 1, x: 0 }}
                exit={{ opacity: 0 }}
                transition={transition.fast}
                className="text-[11px] text-[#3dd68c]/70"
              >
                done
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence initial={false}>
          {state === "active" && (
            <motion.div
              key="progress"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 8 }}
              exit={{ opacity: 0, height: 0 }}
              transition={transition.fast}
              className="overflow-hidden"
            >
              <div className="mt-2 h-[2px] max-w-[180px] overflow-hidden rounded-full bg-white/[0.06]">
                {/* Indeterminate fill: soft sweep, not a bouncing bar. */}
                <motion.div
                  className="h-full rounded-full bg-gradient-to-r from-[#5b8def]/40 via-[#5b8def] to-[#3dd68c]"
                  initial={{ x: "-60%" }}
                  animate={{ x: "160%" }}
                  transition={{
                    duration: 1.35,
                    repeat: Infinity,
                    ease: "easeInOut",
                  }}
                  style={{ width: "36%" }}
                />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.li>
  );
}

function StageIndicator({ state }: { state: PublishingStageState }) {
  return (
    <span className="relative flex h-8 w-8 items-center justify-center">
      <AnimatePresence mode="wait" initial={false}>
        {state === "complete" && (
          <motion.span
            key="complete"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{ duration: duration.base, ease: easeOut }}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-[#3dd68c]/15 text-[#3dd68c] ring-1 ring-[#3dd68c]/25"
          >
            <motion.span
              initial={{ opacity: 0, pathLength: 0 }}
              animate={{ opacity: 1 }}
              transition={transition.fast}
            >
              <Check className="h-3.5 w-3.5" strokeWidth={2.75} />
            </motion.span>
          </motion.span>
        )}

        {state === "failed" && (
          <motion.span
            key="failed"
            initial={{ opacity: 0, scale: 0.92 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0 }}
            transition={transition.base}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-red-400/15 text-red-300 ring-1 ring-red-400/25"
          >
            <X className="h-3.5 w-3.5" strokeWidth={2.5} />
          </motion.span>
        )}

        {state === "active" && (
          <motion.span
            key="active"
            initial={{ opacity: 0, scale: 0.96 }}
            animate={{
              opacity: 1,
              scale: 1,
              boxShadow: [
                "0 0 0 0 rgba(91,141,239,0.28)",
                "0 0 0 6px rgba(91,141,239,0)",
              ],
            }}
            exit={{ opacity: 0, scale: 0.96 }}
            transition={{
              opacity: transition.fast,
              scale: transition.fast,
              boxShadow: {
                duration: 1.8,
                repeat: Infinity,
                ease: "easeOut",
              },
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#5b8def]/45 bg-[#5b8def]/10 text-[#5b8def]"
          >
            <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
          </motion.span>
        )}

        {state === "pending" && (
          <motion.span
            key="pending"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={transition.fast}
            className="flex h-8 w-8 items-center justify-center rounded-full border border-white/[0.07] bg-white/[0.02]"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
          </motion.span>
        )}
      </AnimatePresence>
    </span>
  );
}
