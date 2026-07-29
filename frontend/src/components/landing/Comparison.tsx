"use client";

import { motion } from "framer-motion";

const DECISIONS = [
  "Region",
  "Runtime",
  "Instance size",
  "Container registry",
  "Load balancer",
  "VPC",
  "Subnets",
  "Security groups",
  "IAM roles",
  "TLS mode",
  "Domain registrar",
  "DNS provider",
  "CDN",
  "Health checks",
  "Logging",
  "Metrics",
  "Alerts",
  "Secrets store",
  "Build pack",
  "Port mapping",
  "Autoscaling",
  "Cold starts",
  "Cold storage",
  "Rollback strategy",
  "Staging env",
  "Preview URLs",
  "CORS policy",
  "Rate limits",
  "WAF",
  "Cost caps",
  "Billing alerts",
  "Team access",
  "SSH keys",
  "Bastion host",
  "Ingress rules",
  "Egress rules",
  "Cert renewal",
  "Custom domain",
  "WWW redirect",
  "HTTP→HTTPS",
  "Zero downtime",
  "Blue/green",
];

export function Comparison() {
  return (
    <section className="relative py-24 md:py-36">
      <div className="mx-auto max-w-6xl px-6">
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, margin: "-80px" }}
          transition={{ duration: 0.6 }}
          className="mx-auto mb-16 max-w-2xl text-center"
        >
          <h2 className="text-3xl font-semibold tracking-tight text-zinc-50 md:text-5xl md:leading-[1.1]">
            Forty decisions.
            <br />
            Or one gesture.
          </h2>
        </motion.div>

        <div className="grid items-stretch gap-6 lg:grid-cols-2 lg:gap-8">
          {/* Left — noise */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.55 }}
            className="relative overflow-hidden rounded-2xl border border-white/[0.06] bg-[#0c0c0e] p-6 md:p-8"
          >
            <div className="mb-5 flex items-center justify-between">
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-zinc-600">
                Without Publy
              </span>
              <span className="font-mono text-xs text-zinc-600">40+ decisions</span>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {DECISIONS.map((d, i) => (
                <motion.span
                  key={d}
                  initial={{ opacity: 0 }}
                  whileInView={{ opacity: 1 }}
                  viewport={{ once: true }}
                  transition={{ delay: Math.min(i * 0.015, 0.6), duration: 0.3 }}
                  className="rounded-md border border-white/[0.05] bg-white/[0.02] px-2 py-1 font-mono text-[10px] text-zinc-600 md:text-[11px]"
                >
                  {d}
                </motion.span>
              ))}
            </div>
          </motion.div>

          {/* Right — clarity */}
          <motion.div
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-60px" }}
            transition={{ duration: 0.55, delay: 0.1 }}
            className="relative flex flex-col justify-center overflow-hidden rounded-2xl border border-[#5b8def]/25 bg-gradient-to-b from-[#5b8def]/[0.08] to-transparent p-8 md:p-10"
          >
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(91,141,239,0.2),transparent)]" />
            <div className="relative">
              <span className="font-mono text-xs uppercase tracking-[0.18em] text-[#5b8def]/80">
                With Publy
              </span>
              <ol className="mt-10 space-y-8">
                {[
                  { n: "01", t: "Drop your folder" },
                  { n: "02", t: "Get a live URL" },
                ].map((step) => (
                  <li key={step.n} className="flex items-baseline gap-5">
                    <span className="font-mono text-sm text-[#5b8def]">{step.n}</span>
                    <span className="text-2xl font-medium tracking-tight text-zinc-50 md:text-3xl">
                      {step.t}
                    </span>
                  </li>
                ))}
              </ol>
              <p className="mt-12 font-mono text-sm text-[#5b8def]">
                https://runlet.publy.app
              </p>
            </div>
          </motion.div>
        </div>
      </div>
    </section>
  );
}
