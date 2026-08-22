"use client";

import { motion } from "framer-motion";

/**
 * Ambient background — slow opacity breathe only.
 * Intentionally subtle so stage microinteractions stay the focus.
 */
export function PublishingAnimation() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      <div className="absolute inset-0 bg-glow opacity-80" />
      <div className="absolute inset-0 bg-grid opacity-40" />

      <motion.div
        className="absolute left-1/2 top-[18%] h-[420px] w-[420px] -translate-x-1/2 rounded-full"
        style={{
          background:
            "radial-gradient(circle, rgba(91,141,239,0.14) 0%, transparent 68%)",
        }}
        animate={{ opacity: [0.5, 0.72, 0.5] }}
        transition={{ duration: 6, repeat: Infinity, ease: "easeInOut" }}
      />

      <motion.div
        className="absolute bottom-[12%] left-[18%] h-40 w-40 rounded-full bg-[#3dd68c]/8 blur-3xl"
        animate={{ opacity: [0.2, 0.35, 0.2] }}
        transition={{ duration: 7.5, repeat: Infinity, ease: "easeInOut" }}
      />
    </div>
  );
}
