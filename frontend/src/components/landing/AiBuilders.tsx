"use client";

import { motion } from "framer-motion";

const TOOLS = [
  "Cursor",
  "Claude Code",
  "Lovable",
  "Bolt",
  "Replit",
  "Windsurf",
  "v0",
];

export function AiBuilders() {
  return (
    <section className="relative py-24 md:py-32">
      <div className="mx-auto max-w-5xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6 }}
          className="mx-auto mb-14 max-w-2xl text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-4xl">
            Built for AI builders,
            <br />
            <span className="text-zinc-500">not just developers.</span>
          </h2>
          <p className="mt-5 text-zinc-400">
            If you can generate an app, you should be able to publish it —
            without learning the cloud.
          </p>
        </motion.div>

        <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-6 md:gap-x-14">
          {TOOLS.map((name, i) => (
            <motion.span
              key={name}
              initial={{ opacity: 0, y: 8 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true }}
              transition={{ delay: i * 0.05, duration: 0.4 }}
              className="text-lg font-medium tracking-tight text-zinc-500 transition-colors hover:text-zinc-200 md:text-xl"
            >
              {name}
            </motion.span>
          ))}
        </div>
      </div>
    </section>
  );
}
