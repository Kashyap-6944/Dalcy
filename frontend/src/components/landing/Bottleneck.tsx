"use client";

import { motion } from "framer-motion";

export function Bottleneck() {
  return (
    <section className="relative py-24 md:py-32">
      <div className="mx-auto max-w-5xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 24 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-100px" }}
          transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
          className="mx-auto max-w-2xl text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            The bottleneck moved.
          </h2>
          <p className="mt-5 text-lg text-zinc-400">
            Writing software used to be the hard part.
            Now anyone can generate an app in minutes —
            and then spend days trying to put it online.
          </p>
        </motion.div>

        <div className="mt-16 grid gap-6 md:grid-cols-2 md:gap-10">
          <motion.div
            initial={{ opacity: 0, x: -20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-white/[0.02] p-8 md:p-10"
          >
            <div className="mb-6 font-mono text-xs uppercase tracking-[0.2em] text-zinc-600">
              Yesterday
            </div>
            <p className="text-2xl font-medium tracking-tight text-zinc-300 md:text-3xl">
              Hard to write.
            </p>
            <p className="mt-3 text-zinc-500">
              Weeks of engineering before you had something to show.
            </p>
            <div className="mt-10 h-px w-full bg-gradient-to-r from-transparent via-white/10 to-transparent" />
            <div className="mt-8 flex items-end gap-1.5">
              {[40, 55, 48, 70, 62, 85, 78, 95].map((h, i) => (
                <motion.div
                  key={i}
                  initial={{ height: 8 }}
                  whileInView={{ height: h }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.2 + i * 0.05, duration: 0.5 }}
                  className="flex-1 rounded-sm bg-zinc-700/60"
                />
              ))}
            </div>
            <p className="mt-3 font-mono text-[11px] text-zinc-600">
              time to first working build →
            </p>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, x: 20 }}
            whileInView={{ opacity: 1, x: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.55, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}
            className="relative overflow-hidden rounded-2xl border border-[#5b8def]/25 bg-[#5b8def]/[0.04] p-8 md:p-10"
          >
            <div className="pointer-events-none absolute -right-10 -top-10 h-40 w-40 rounded-full bg-[#5b8def]/15 blur-3xl" />
            <div className="mb-6 font-mono text-xs uppercase tracking-[0.2em] text-[#5b8def]/70">
              Today
            </div>
            <p className="text-2xl font-medium tracking-tight text-zinc-50 md:text-3xl">
              Hard to ship.
            </p>
            <p className="mt-3 text-zinc-400">
              The app is ready. Docker, DNS, SSL, and cloud config are not.
            </p>
            <div className="mt-10 h-px w-full bg-gradient-to-r from-transparent via-[#5b8def]/30 to-transparent" />
            <div className="mt-8 flex items-end gap-1.5">
              {[18, 22, 20, 25, 90, 95, 92, 100].map((h, i) => (
                <motion.div
                  key={i}
                  initial={{ height: 8 }}
                  whileInView={{ height: h }}
                  viewport={{ once: true }}
                  transition={{ delay: 0.25 + i * 0.05, duration: 0.5 }}
                  className={`flex-1 rounded-sm ${
                    i < 4 ? "bg-[#5b8def]/40" : "bg-zinc-700/50"
                  }`}
                />
              ))}
            </div>
            <p className="mt-3 font-mono text-[11px] text-zinc-500">
              <span className="text-[#5b8def]">build</span>
              {"  ·  "}
              <span className="text-zinc-600">stuck on deploy →</span>
            </p>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
