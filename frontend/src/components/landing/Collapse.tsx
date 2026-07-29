"use client";

import { useEffect, useState } from "react";
import { motion, useInView } from "framer-motion";
import { useRef } from "react";

const TRADITIONAL = [
  "Code",
  "Docker",
  "Cloud",
  "DNS",
  "SSL",
  "Network",
  "Deploy",
  "Share",
];

const PUBLY = ["Code", "Publish", "Share"];

export function Collapse() {
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInView(ref, { once: true, margin: "-120px" });
  const [phase, setPhase] = useState<"wide" | "collapsing" | "done">("wide");

  useEffect(() => {
    if (!inView) return;
    const t1 = setTimeout(() => setPhase("collapsing"), 900);
    const t2 = setTimeout(() => setPhase("done"), 2200);
    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
    };
  }, [inView]);

  return (
    <section id="shift" className="relative py-24 md:py-36">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_50%_40%_at_50%_50%,rgba(91,141,239,0.06),transparent)]" />

      <div ref={ref} className="relative mx-auto max-w-5xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6 }}
          className="mx-auto mb-16 max-w-2xl text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            Eight steps.
            <br />
            Collapsed to three.
          </h2>
          <p className="mt-5 text-lg text-zinc-400">
            Traditional deployment is a chain of tools.
            Publy is a single motion.
          </p>
        </motion.div>

        {/* Traditional chain */}
        <div className="mb-4 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-zinc-600">
          Traditional path
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 md:gap-0">
          {TRADITIONAL.map((step, i) => {
            const isInfra = !["Code", "Share"].includes(step);

            return (
              <div key={step} className="flex items-center">
                <motion.div
                  animate={
                    phase === "wide"
                      ? { opacity: 1, scale: 1, filter: "blur(0px)" }
                      : isInfra
                        ? {
                            opacity: 0,
                            scale: 0.6,
                            filter: "blur(6px)",
                          }
                        : { opacity: 1, scale: 1 }
                  }
                  transition={{
                    duration: 0.7,
                    delay: isInfra ? i * 0.06 : 0,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className={`rounded-xl border px-3 py-2 font-mono text-xs md:px-4 md:text-sm ${
                    isInfra
                      ? "border-white/[0.06] bg-white/[0.02] text-zinc-500"
                      : "border-white/[0.12] bg-white/[0.04] text-zinc-200"
                  }`}
                >
                  {step}
                </motion.div>
                {i < TRADITIONAL.length - 1 && (
                  <motion.span
                    animate={
                      phase !== "wide"
                        ? { opacity: 0, width: 0, margin: 0 }
                        : { opacity: 1 }
                    }
                    transition={{ duration: 0.4, delay: i * 0.05 }}
                    className="mx-1 hidden text-zinc-700 md:inline md:mx-2"
                  >
                    →
                  </motion.span>
                )}
              </div>
            );
          })}
        </div>

        {/* Arrow / transform moment */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={phase !== "wide" ? { opacity: 1 } : { opacity: 0.3 }}
          className="my-10 flex justify-center"
        >
          <div className="flex flex-col items-center gap-2">
            <motion.div
              animate={
                phase === "collapsing"
                  ? { scaleY: [1, 1.4, 1], opacity: [0.4, 1, 0.7] }
                  : {}
              }
              transition={{ duration: 0.8 }}
              className="h-10 w-px bg-gradient-to-b from-zinc-700 to-[#5b8def]"
            />
            <span className="font-mono text-[11px] text-[#5b8def]">publy</span>
          </div>
        </motion.div>

        {/* Publy path */}
        <div className="mb-4 text-center font-mono text-[11px] uppercase tracking-[0.2em] text-[#5b8def]/70">
          With Publy
        </div>
        <motion.div
          animate={
            phase === "done"
              ? { opacity: 1, y: 0, scale: 1 }
              : phase === "collapsing"
                ? { opacity: 0.6, y: 8, scale: 0.98 }
                : { opacity: 0.35, y: 16, scale: 0.96 }
          }
          transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}
          className="flex flex-wrap items-center justify-center gap-3"
        >
          {PUBLY.map((step, i) => (
            <div key={step} className="flex items-center gap-3">
              <div className="rounded-xl border border-[#5b8def]/35 bg-[#5b8def]/10 px-5 py-3 font-mono text-sm text-zinc-100 shadow-[0_0_40px_-12px_rgba(91,141,239,0.45)]">
                {step}
              </div>
              {i < PUBLY.length - 1 && (
                <span className="text-[#5b8def]/50">→</span>
              )}
            </div>
          ))}
        </motion.div>
      </div>
    </section>
  );
}
