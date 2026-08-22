"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { duration, easeOut, transition } from "@/lib/publishing-motion";

interface ExpandableSectionProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}

export function ExpandableSection({
  title,
  children,
  defaultOpen = false,
}: ExpandableSectionProps) {
  const [open, setOpen] = useState(defaultOpen);

  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.08] bg-white/[0.02]">
      <motion.button
        type="button"
        onClick={() => setOpen((value) => !value)}
        whileHover={{ backgroundColor: "rgba(255,255,255,0.03)" }}
        transition={transition.fast}
        className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-medium text-zinc-300"
        aria-expanded={open}
      >
        {title}
        <motion.span
          animate={{ rotate: open ? 180 : 0 }}
          transition={transition.base}
        >
          <ChevronDown className="h-4 w-4 text-zinc-500" />
        </motion.span>
      </motion.button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: duration.slow, ease: easeOut }}
            className="overflow-hidden"
          >
            <div className="border-t border-white/[0.06] px-4 py-4">
              {children}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
