"use client";

import { useEffect, useState } from "react";
import { motion } from "framer-motion";

const FRAMES = ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"];

interface SpinnerLineProps {
  text: string;
  duration: number;
  onDone: () => void;
}

export function SpinnerLine({ text, duration, onDone }: SpinnerLineProps) {
  const [frame, setFrame] = useState(0);
  const [done, setDone] = useState(false);

  useEffect(() => {
    const interval = setInterval(() => {
      setFrame((f) => (f + 1) % FRAMES.length);
    }, 70);

    const timeout = setTimeout(() => {
      setDone(true);
      clearInterval(interval);
      onDone();
    }, duration);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, [duration, onDone]);

  if (done) {
    return (
      <div className="font-mono text-[13px] leading-6 text-[#a1a1aa]">
        <span className="text-[#3dd68c]">✓</span>
        <span className="ml-2">{text.replace(/\.\.\.$/, "")}</span>
      </div>
    );
  }

  return (
    <div className="font-mono text-[13px] leading-6 text-[#a1a1aa]">
      <span className="inline-block w-4 text-[#5b8def]">{FRAMES[frame]}</span>
      <span className="ml-1">{text}</span>
    </div>
  );
}

interface ProgressBarProps {
  duration: number;
  onDone: () => void;
}

export function ProgressBar({ duration, onDone }: ProgressBarProps) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const start = Date.now();
    let raf: number;

    const tick = () => {
      const elapsed = Date.now() - start;
      const p = Math.min(elapsed / duration, 1);
      // slight ease-out
      const eased = 1 - Math.pow(1 - p, 1.8);
      setProgress(eased * 100);
      if (p < 1) {
        raf = requestAnimationFrame(tick);
      } else {
        onDone();
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [duration, onDone]);

  const filled = Math.round((progress / 100) * 20);
  const bar = "█".repeat(filled) + "░".repeat(20 - filled);

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      className="font-mono text-[13px] leading-6"
    >
      <span className="text-[#5b8def]">{bar}</span>
      <span className="ml-3 tabular-nums text-[#a1a1aa]">
        {Math.round(progress)}%
      </span>
    </motion.div>
  );
}

export function BlinkingCursor({ visible = true }: { visible?: boolean }) {
  if (!visible) return null;
  return (
    <span
      className="ml-0.5 inline-block h-[1.05em] w-[0.55em] translate-y-[0.12em] rounded-[1px] bg-[#5b8def]/90"
      style={{
        animation: "terminal-blink 1.05s steps(1) infinite",
      }}
    />
  );
}
