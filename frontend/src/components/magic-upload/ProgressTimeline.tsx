"use client";

import { motion } from "framer-motion";
import { Check, LoaderCircle, X } from "lucide-react";
import {
  PROGRESS_STAGES,
  type ProgressStageState,
} from "@/lib/progress-stages";

interface ProgressTimelineProps {
  states: ProgressStageState[];
}

export function ProgressTimeline({ states }: ProgressTimelineProps) {
  return (
    <ol className="mx-auto w-full max-w-md space-y-0" aria-label="Deployment progress">
      {PROGRESS_STAGES.map((label, index) => {
        const state = states[index] ?? "pending";
        const isLast = index === PROGRESS_STAGES.length - 1;

        return (
          <li
            key={label}
            className="grid grid-cols-[28px_1fr] gap-3"
            aria-current={state === "active" ? "step" : undefined}
          >
            <div className="flex flex-col items-center">
              <StageDot state={state} />
              {!isLast && (
                <span
                  className={`my-1 w-px flex-1 min-h-6 ${
                    state === "complete"
                      ? "bg-[#3dd68c]/40"
                      : state === "failed"
                        ? "bg-red-400/30"
                        : "bg-white/[0.08]"
                  }`}
                />
              )}
            </div>
            <div className={isLast ? "pb-0 pt-0.5" : "pb-5 pt-0.5"}>
              <p
                className={`text-[15px] font-medium leading-5 ${
                  state === "complete"
                    ? "text-[#3dd68c]"
                    : state === "active"
                      ? "text-zinc-50"
                      : state === "failed"
                        ? "text-red-300"
                        : "text-zinc-600"
                }`}
              >
                {label}
                {state === "active" && (
                  <motion.span
                    className="ml-2 inline-block text-xs font-normal text-[#5b8def]"
                    animate={{ opacity: [0.4, 1, 0.4] }}
                    transition={{ duration: 1.4, repeat: Infinity }}
                  >
                    in progress
                  </motion.span>
                )}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function StageDot({ state }: { state: ProgressStageState }) {
  if (state === "complete") {
    return (
      <motion.span
        initial={{ scale: 0.7, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        className="flex h-7 w-7 items-center justify-center rounded-full bg-[#3dd68c]/15 text-[#3dd68c]"
      >
        <Check className="h-3.5 w-3.5" strokeWidth={2.5} />
      </motion.span>
    );
  }

  if (state === "failed") {
    return (
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-red-400/15 text-red-300">
        <X className="h-3.5 w-3.5" strokeWidth={2.5} />
      </span>
    );
  }

  if (state === "active") {
    return (
      <motion.span
        className="flex h-7 w-7 items-center justify-center rounded-full border border-[#5b8def]/40 bg-[#5b8def]/10 text-[#5b8def]"
        animate={{ boxShadow: ["0 0 0 0 rgba(91,141,239,0.35)", "0 0 0 8px rgba(91,141,239,0)"] }}
        transition={{ duration: 1.6, repeat: Infinity }}
      >
        <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
      </motion.span>
    );
  }

  return (
    <span className="flex h-7 w-7 items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.02]">
      <span className="h-1.5 w-1.5 rounded-full bg-zinc-700" />
    </span>
  );
}
