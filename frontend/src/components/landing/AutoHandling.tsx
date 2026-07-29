"use client";

import { motion } from "framer-motion";
import { Check } from "lucide-react";

const HANDLED = [
  "Framework detection",
  "Dependency packaging",
  "Runtime provisioning",
  "Networking",
  "SSL certificates",
  "Secure share URL",
  "Updates on republish",
];

export function AutoHandling() {
  return (
    <section className="relative py-24 md:py-32">
      <div className="mx-auto max-w-3xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6 }}
          className="mb-14 text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            Publy handles the rest.
          </h2>
          <p className="mt-5 text-lg text-zinc-400">
            You bring the software. Everything between code and a URL is automatic.
          </p>
        </motion.div>

        <ul className="space-y-1">
          {HANDLED.map((item, i) => (
            <motion.li
              key={item}
              initial={{ opacity: 0, x: -10 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true, margin: "-30px" }}
              transition={{
                duration: 0.4,
                delay: i * 0.07,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="flex items-center gap-4 rounded-xl px-3 py-3.5"
            >
              <motion.span
                initial={{ scale: 0.5, opacity: 0 }}
                whileInView={{ scale: 1, opacity: 1 }}
                viewport={{ once: true }}
                transition={{
                  delay: 0.15 + i * 0.07,
                  type: "spring",
                  stiffness: 400,
                  damping: 22,
                }}
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#3dd68c]/15"
              >
                <Check className="h-3.5 w-3.5 text-[#3dd68c]" strokeWidth={2.5} />
              </motion.span>
              <span className="text-base text-zinc-300 md:text-lg">{item}</span>
            </motion.li>
          ))}
        </ul>
      </div>
    </section>
  );
}
