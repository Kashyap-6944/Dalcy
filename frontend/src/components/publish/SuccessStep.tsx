"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { Check, Copy, ExternalLink, RotateCcw } from "lucide-react";
import { Button } from "../ui/Button";

const DEMO_URL = "https://runlet.publy.app";

interface SuccessStepProps {
  onReset: () => void;
}

function Particle({ delay, x }: { delay: number; x: number }) {
  return (
    <motion.div
      className="absolute h-1.5 w-1.5 rounded-full bg-[#3dd68c]"
      style={{ left: `calc(50% + ${x}px)`, top: "40%" }}
      initial={{ opacity: 0, y: 0, scale: 0 }}
      animate={{
        opacity: [0, 1, 0],
        y: [-20, -80 - Math.abs(x) * 0.3],
        scale: [0, 1.2, 0.4],
        x: [0, x * 0.4],
      }}
      transition={{
        duration: 1.4,
        delay,
        ease: "easeOut",
      }}
    />
  );
}

export function SuccessStep({ onReset }: SuccessStepProps) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const id = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(id);
  }, [copied]);

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(DEMO_URL);
      setCopied(true);
    } catch {
      setCopied(true);
    }
  };

  const particles = [-60, -40, -20, 0, 20, 40, 60, -50, 50, -10, 30];

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
      className="relative mx-auto w-full max-w-lg text-center"
    >
      {particles.map((x, i) => (
        <Particle key={i} delay={0.15 + i * 0.04} x={x} />
      ))}

      {/* Success checkmark */}
      <motion.div
        initial={{ scale: 0.6, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 18, delay: 0.1 }}
        className="mx-auto mb-8 flex h-20 w-20 items-center justify-center rounded-full bg-[#3dd68c]/15 shadow-[0_0_60px_-10px_rgba(61,214,140,0.5)]"
      >
        <svg width="40" height="40" viewBox="0 0 40 40" fill="none">
          <motion.path
            d="M10 20.5L17 27.5L30 13"
            stroke="#3dd68c"
            strokeWidth="3"
            strokeLinecap="round"
            strokeLinejoin="round"
            initial={{ pathLength: 0 }}
            animate={{ pathLength: 1 }}
            transition={{ duration: 0.55, delay: 0.25, ease: "easeOut" }}
          />
        </svg>
      </motion.div>

      <motion.h1
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.3, duration: 0.45 }}
        className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl"
      >
        🎉 Your application is now live.
      </motion.h1>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.42, duration: 0.45 }}
        className="mt-8"
      >
        <div className="inline-flex items-center gap-2 rounded-xl border border-white/[0.1] bg-white/[0.03] px-5 py-3 font-mono text-sm text-[#5b8def]">
          <span className="h-1.5 w-1.5 rounded-full bg-[#3dd68c] shadow-[0_0_6px_#3dd68c]" />
          {DEMO_URL}
        </div>
      </motion.div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.52, duration: 0.45 }}
        className="mt-10 flex flex-col items-center justify-center gap-3 sm:flex-row"
      >
        <Button href="/demo/invoice" size="lg">
          <ExternalLink className="h-4 w-4" />
          Open Application
        </Button>
        <Button variant="secondary" size="lg" onClick={copyUrl}>
          {copied ? (
            <>
              <Check className="h-4 w-4 text-[#3dd68c]" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-4 w-4" />
              Copy URL
            </>
          )}
        </Button>
        <Button variant="ghost" size="lg" onClick={onReset}>
          <RotateCcw className="h-4 w-4" />
          Publish Another
        </Button>
      </motion.div>
    </motion.div>
  );
}
