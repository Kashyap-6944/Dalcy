"use client";

import Link from "next/link";
import { formatBytes } from "@/api/accountApi";
import type { PublicPlan } from "@/api/plansApi";
import { planPositioning } from "@/lib/plan-copy";

export function PlanCard({
  plan,
  current,
  loggedIn,
  pending,
  canUpgrade,
  declined,
  requesting,
  onRequestAccess,
  onRequestUpgrade,
}: {
  plan: PublicPlan;
  current: boolean;
  loggedIn: boolean;
  pending: boolean;
  canUpgrade: boolean;
  declined: boolean;
  requesting: boolean;
  onRequestAccess: (plan: PublicPlan) => void;
  onRequestUpgrade: (plan: PublicPlan) => void;
}) {
  const isFree = plan.key === "FREE";
  const freeHref = loggedIn ? "/publish" : "/signup";

  return (
    <article
      className={`flex flex-col rounded-2xl border p-6 ${
        current
          ? "border-[#5b8def]/40 bg-[#5b8def]/[0.07]"
          : "border-white/[0.08] bg-white/[0.03]"
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <h2 className="text-xl font-semibold text-zinc-50">{plan.displayName}</h2>
        {current && (
          <span className="rounded-full bg-white/[0.08] px-2.5 py-0.5 text-xs font-medium text-zinc-200">
            Current plan
          </span>
        )}
      </div>
      <p className="mt-2 min-h-[3rem] text-sm leading-relaxed text-zinc-400">
        {planPositioning(plan.key)}
      </p>
      <ul className="mt-6 space-y-2 text-sm text-zinc-200">
        <li>{plan.limits.maxProjects} projects</li>
        <li>{formatBytes(plan.limits.maxTotalStorageBytes)} storage</li>
        <li>{formatBytes(plan.limits.maxUploadBytes)} per upload</li>
      </ul>
      <div className="mt-8">
        {isFree ? (
          <Link
            href={freeHref}
            className="inline-flex h-11 w-full items-center justify-center rounded-xl bg-white text-sm font-medium text-zinc-950 hover:bg-zinc-100"
          >
            Start publishing
          </Link>
        ) : current ? (
          <span className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.1] text-sm text-zinc-400">
            Your current plan
          </span>
        ) : loggedIn && pending && canUpgrade ? (
          <span className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-amber-400/20 bg-amber-400/10 text-sm text-amber-200">
            Upgrade request pending
          </span>
        ) : loggedIn && canUpgrade ? (
          <button
            type="button"
            disabled={requesting}
            onClick={() => onRequestUpgrade(plan)}
            className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.04] text-sm font-medium text-zinc-100 hover:bg-white/[0.08] disabled:opacity-50"
          >
            {requesting ? "Requesting…" : "Request upgrade"}
          </button>
        ) : loggedIn ? (
          <span className="inline-flex h-11 w-full items-center justify-center text-sm text-zinc-600">
            {declined ? "Upgrade request declined" : ""}
          </span>
        ) : (
          <button
            type="button"
            onClick={() => onRequestAccess(plan)}
            className="inline-flex h-11 w-full items-center justify-center rounded-xl border border-white/[0.12] bg-white/[0.04] text-sm font-medium text-zinc-100 hover:bg-white/[0.08]"
          >
            Request beta access
          </button>
        )}
      </div>
    </article>
  );
}
