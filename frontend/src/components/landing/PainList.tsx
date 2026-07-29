"use client";

import { motion } from "framer-motion";

const PAINS = [
  { name: "Docker", detail: "Images, layers, registries — for a weekend app." },
  { name: "Cloud accounts", detail: "AWS, GCP, or Azure before anyone can click a link." },
  { name: "DNS", detail: "Records, TTL, propagation. Just to get a hostname." },
  { name: "SSL certificates", detail: "Certbot, renewals, HTTPS or browsers yell." },
  { name: "Networking", detail: "Ports, firewalls, reverse proxies, CORS." },
  { name: "CI / CD", detail: "Pipelines for something you might delete tomorrow." },
  { name: "Kubernetes", detail: "Orchestration for software that fits in a folder." },
  { name: "Env & secrets", detail: "Config sprawl before the first user." },
];

export function PainList() {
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
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            What you still have to learn
            <br />
            <span className="text-zinc-500">just to ship one small app.</span>
          </h2>
        </motion.div>

        <ul className="mx-auto max-w-2xl divide-y divide-white/[0.05]">
          {PAINS.map((item, i) => (
            <motion.li
              key={item.name}
              initial={{ opacity: 0, y: 12 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-40px" }}
              transition={{
                duration: 0.4,
                delay: i * 0.04,
                ease: [0.22, 1, 0.36, 1],
              }}
              className="flex items-baseline justify-between gap-6 py-5"
            >
              <span className="text-lg font-medium tracking-tight text-zinc-200 md:text-xl">
                {item.name}
              </span>
              <span className="max-w-[55%] text-right text-sm text-zinc-500">
                {item.detail}
              </span>
            </motion.li>
          ))}
        </ul>

        <motion.p
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ delay: 0.3, duration: 0.5 }}
          className="mx-auto mt-12 max-w-md text-center text-zinc-500"
        >
          None of this is the product.
          It&apos;s the tax on sharing it.
        </motion.p>
      </div>
    </section>
  );
}
