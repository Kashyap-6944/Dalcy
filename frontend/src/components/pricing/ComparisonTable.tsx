"use client";

import { formatBytes } from "@/api/accountApi";
import type { PublicPlan } from "@/api/plansApi";

export function ComparisonTable({ plans }: { plans: PublicPlan[] }) {
  return (
    <section className="mt-20">
      <h2 className="text-center text-2xl font-semibold text-zinc-50">
        Compare plans
      </h2>
      <p className="mx-auto mt-2 max-w-lg text-center text-sm text-zinc-500">
        Every plan includes a public shareable link for each project.
      </p>

      <div className="mt-8 hidden overflow-x-auto md:block">
        <table className="w-full min-w-[560px] border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-white/[0.08] text-zinc-400">
              <th className="py-3 pr-4 font-medium">Capability</th>
              {plans.map((plan) => (
                <th key={plan.key} className="py-3 px-4 font-medium">
                  {plan.displayName}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="text-zinc-200">
            <tr className="border-b border-white/[0.06]">
              <td className="py-3 pr-4 text-zinc-400">Projects</td>
              {plans.map((plan) => (
                <td key={plan.key} className="py-3 px-4">
                  {plan.limits.maxProjects}
                </td>
              ))}
            </tr>
            <tr className="border-b border-white/[0.06]">
              <td className="py-3 pr-4 text-zinc-400">Storage</td>
              {plans.map((plan) => (
                <td key={plan.key} className="py-3 px-4">
                  {formatBytes(plan.limits.maxTotalStorageBytes)}
                </td>
              ))}
            </tr>
            <tr className="border-b border-white/[0.06]">
              <td className="py-3 pr-4 text-zinc-400">Maximum upload size</td>
              {plans.map((plan) => (
                <td key={plan.key} className="py-3 px-4">
                  {formatBytes(plan.limits.maxUploadBytes)}
                </td>
              ))}
            </tr>
            <tr>
              <td className="py-3 pr-4 text-zinc-400">Public shareable links</td>
              {plans.map((plan) => (
                <td key={plan.key} className="py-3 px-4">
                  Included
                </td>
              ))}
            </tr>
          </tbody>
        </table>
      </div>

      <div className="mt-8 grid gap-4 md:hidden">
        {plans.map((plan) => (
          <div
            key={plan.key}
            className="rounded-xl border border-white/[0.08] bg-white/[0.03] p-4"
          >
            <h3 className="font-medium text-zinc-100">{plan.displayName}</h3>
            <dl className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">Projects</dt>
                <dd>{plan.limits.maxProjects}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">Storage</dt>
                <dd>{formatBytes(plan.limits.maxTotalStorageBytes)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">Maximum upload</dt>
                <dd>{formatBytes(plan.limits.maxUploadBytes)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt className="text-zinc-500">Public links</dt>
                <dd>Included</dd>
              </div>
            </dl>
          </div>
        ))}
      </div>
    </section>
  );
}
