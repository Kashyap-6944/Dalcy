"use client";

import { useAdminOverview } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";

export function AdminOverview() {
  const userQuery = useCurrentUser();
  const overviewQuery = useAdminOverview(isAdminUser(userQuery.data));
  const overview = overviewQuery.data;

  if (overviewQuery.isPending) {
    return <p className="text-sm text-zinc-500">Loading overview…</p>;
  }

  if (overviewQuery.isError || !overview) {
    return (
      <p className="text-sm text-red-300">
        Couldn&apos;t load the platform overview.
      </p>
    );
  }

  const cards = [
    { label: "Users", value: overview.users.total },
    { label: "Projects", value: overview.projects.total },
    { label: "Deployments", value: overview.deployments.total },
    { label: "Running", value: overview.deployments.running },
    { label: "Failed", value: overview.deployments.failed },
    { label: "Stopped", value: overview.deployments.stopped },
  ];

  const plans = Object.entries(overview.users.byPlan);

  return (
    <div className="space-y-8">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {cards.map((card) => (
          <div
            key={card.label}
            className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4"
          >
            <div className="text-xs uppercase tracking-wide text-zinc-500">
              {card.label}
            </div>
            <div className="mt-2 font-mono text-3xl text-zinc-50">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4">
        <div className="text-xs uppercase tracking-wide text-zinc-500">
          Users by plan
        </div>
        <div className="mt-3 flex flex-wrap gap-6">
          {plans.map(([key, count]) => (
            <div key={key}>
              <div className="text-sm text-zinc-400">{key}</div>
              <div className="font-mono text-xl text-zinc-100">{count}</div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
