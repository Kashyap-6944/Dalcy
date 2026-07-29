"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";

const STEPS = [
  "Provision Runtime",
  "Configure Networking",
  "Generate Secure URL",
  "Launch Application",
];

interface PublishingStepProps {
  onComplete: () => void;
}

export function PublishingStep({ onComplete }: PublishingStepProps) {
  const [progress, setProgress] = useState(0);
  const [stepIndex, setStepIndex] = useState(0);

  useEffect(() => {
    const duration = 7000; // 7 seconds
    const start = Date.now();
    let raf: number;

    const tick = () => {
      const elapsed = Date.now() - start;
      const p = Math.min(elapsed / duration, 1);
      // Ease-out cubic for premium feel
      const eased = 1 - Math.pow(1 - p, 2.2);
      setProgress(eased * 100);
      setStepIndex(Math.min(Math.floor(eased * STEPS.length), STEPS.length - 1));

      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        setTimeout(onComplete, 350);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onComplete]);

  const radius = 54;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference - (progress / 100) * circumference;

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto flex w-full max-w-md flex-col items-center"
    >
      <div className="mb-10 text-center">
        <h1 className="text-3xl font-semibold tracking-tight text-zinc-50">
          Publishing
        </h1>
        <p className="mt-3 text-zinc-400">Provisioning your runtime…</p>
      </div>

      <div className="relative mb-12">
        <svg width="140" height="140" className="-rotate-90">
          <circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="rgba(255,255,255,0.06)"
            strokeWidth="6"
          />
          <motion.circle
            cx="70"
            cy="70"
            r={radius}
            fill="none"
            stroke="url(#progressGradient)"
            strokeWidth="6"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            style={{ filter: "drop-shadow(0 0 8px rgba(91,141,239,0.45))" }}
          />
          <defs>
            <linearGradient id="progressGradient" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#5b8def" />
              <stop offset="100%" stopColor="#3dd68c" />
            </linearGradient>
          </defs>
        </svg>
        <div className="absolute inset-0 flex items-center justify-center">
          <span className="text-2xl font-semibold tabular-nums tracking-tight text-zinc-100">
            {Math.round(progress)}%
          </span>
        </div>
      </div>

      <ul className="w-full space-y-2">
        {STEPS.map((label, index) => {
          const done = index < stepIndex || progress >= 99;
          const active = index === stepIndex && progress < 99;

          return (
            <motion.li
              key={label}
              animate={{
                opacity: done || active ? 1 : 0.35,
              }}
              className="flex items-center gap-3 rounded-xl border border-white/[0.05] bg-white/[0.02] px-4 py-3"
            >
              <div
                className={`h-2 w-2 rounded-full ${
                  done
                    ? "bg-[#3dd68c] shadow-[0_0_8px_#3dd68c]"
                    : active
                      ? "animate-pulse bg-[#5b8def] shadow-[0_0_8px_#5b8def]"
                      : "bg-white/15"
                }`}
              />
              <span
                className={`text-sm ${
                  done || active ? "text-zinc-200" : "text-zinc-600"
                }`}
              >
                {label}
              </span>
            </motion.li>
          );
        })}
      </ul>
    </motion.div>
  );
}
