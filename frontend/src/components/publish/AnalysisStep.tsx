"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { Check, Loader2 } from "lucide-react";

const STEPS = [
  { id: "framework", label: "Detecting Framework", duration: 900 },
  { id: "deps", label: "Reading Dependencies", duration: 1100 },
  { id: "runtime", label: "Preparing Runtime", duration: 1000 },
  { id: "package", label: "Packaging Application", duration: 1200 },
];

interface AnalysisStepProps {
  folderName: string;
  onComplete: () => void;
}

export function AnalysisStep({ folderName, onComplete }: AnalysisStepProps) {
  const [completedCount, setCompletedCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const timeoutIds: ReturnType<typeof setTimeout>[] = [];

    const run = async () => {
      for (let i = 0; i < STEPS.length; i++) {
        await new Promise<void>((resolve) => {
          const id = setTimeout(() => {
            if (!cancelled) setCompletedCount(i + 1);
            resolve();
          }, STEPS[i].duration);
          timeoutIds.push(id);
        });
      }
      if (!cancelled) {
        const id = setTimeout(onComplete, 400);
        timeoutIds.push(id);
      }
    };

    run();
    return () => {
      cancelled = true;
      timeoutIds.forEach(clearTimeout);
    };
  }, [onComplete]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-md"
    >
      <div className="mb-10 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">
          Analyzing
        </h1>
        <p className="mt-3 font-mono text-sm text-zinc-500">{folderName}</p>
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.02] p-6">
        <ul className="space-y-1">
          {STEPS.map((step, index) => {
            const done = index < completedCount;
            const active = index === completedCount;

            return (
              <motion.li
                key={step.id}
                initial={{ opacity: 0, x: -8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ delay: index * 0.08, duration: 0.4 }}
                className="flex items-center gap-3 rounded-xl px-3 py-3"
              >
                <div className="relative flex h-7 w-7 shrink-0 items-center justify-center">
                  <AnimatePresence mode="wait">
                    {done ? (
                      <motion.div
                        key="check"
                        initial={{ scale: 0.5, opacity: 0 }}
                        animate={{ scale: 1, opacity: 1 }}
                        className="flex h-7 w-7 items-center justify-center rounded-full bg-[#3dd68c]/15"
                      >
                        <Check
                          className="h-4 w-4 text-[#3dd68c]"
                          strokeWidth={2.5}
                        />
                      </motion.div>
                    ) : active ? (
                      <motion.div
                        key="loading"
                        initial={{ opacity: 0 }}
                        animate={{ opacity: 1 }}
                        className="flex h-7 w-7 items-center justify-center"
                      >
                        <Loader2 className="h-5 w-5 animate-spin text-[#5b8def]" />
                      </motion.div>
                    ) : (
                      <motion.div
                        key="pending"
                        className="h-2.5 w-2.5 rounded-full bg-white/10"
                      />
                    )}
                  </AnimatePresence>
                </div>
                <span
                  className={`text-sm font-medium transition-colors ${
                    done
                      ? "text-zinc-300"
                      : active
                        ? "text-zinc-100"
                        : "text-zinc-600"
                  }`}
                >
                  {step.label}
                </span>
              </motion.li>
            );
          })}
        </ul>

        {/* Progress bar */}
        <div className="mt-4 h-1 overflow-hidden rounded-full bg-white/[0.06]">
          <motion.div
            className="h-full rounded-full bg-gradient-to-r from-[#5b8def] to-[#3dd68c]"
            initial={{ width: "0%" }}
            animate={{
              width: `${(completedCount / STEPS.length) * 100}%`,
            }}
            transition={{ duration: 0.4, ease: "easeOut" }}
          />
        </div>
      </div>
    </motion.div>
  );
}
