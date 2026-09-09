"use client";

import { useState } from "react";
import Link from "next/link";
import { formatBytes } from "@/api/accountApi";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { useChangeAdminUserPlan, useAdminUser } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { usePublicPlans } from "@/hooks/usePlans";
import { isAdminUser } from "@/lib/admin";
import { AdminConfirm } from "./AdminConfirm";
import { formatWhen } from "./AdminTable";

export function AdminUserDetail({ userId }: { userId: string }) {
  const userQuery = useCurrentUser();
  const detailQuery = useAdminUser(userId, isAdminUser(userQuery.data));
  const plansQuery = usePublicPlans();
  const changePlan = useChangeAdminUserPlan();
  const user = detailQuery.data;
  const [selectedPlan, setSelectedPlan] = useState("");
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (detailQuery.isPending) {
    return <p className="text-sm text-zinc-500">Loading user…</p>;
  }

  if (!user) {
    return <p className="text-sm text-red-300">User not found.</p>;
  }

  const nextPlan = selectedPlan || user.plan.key;

  return (
    <div className="space-y-6">
      <Link href="/admin/users" className="text-sm text-zinc-500 hover:text-zinc-300">
        ← Users
      </Link>
      <div>
        <h2 className="text-xl font-semibold text-zinc-50">{user.name}</h2>
        <p className="mt-1 text-sm text-zinc-500">{user.email}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Role" value={user.role} />
        <Stat label="Plan" value={user.plan.displayName} />
        <Stat
          label="Projects"
          value={`${user.usage.projects} / ${user.limits.maxProjects}`}
        />
        <Stat
          label="Storage"
          value={`${formatBytes(user.usage.storageBytes)} / ${formatBytes(user.limits.maxTotalStorageBytes)}`}
        />
      </div>
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4">
        <div className="text-xs uppercase tracking-wide text-zinc-500">Change plan</div>
        {error ? <p className="mt-2 text-sm text-red-300">{error}</p> : null}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <select
            value={nextPlan}
            onChange={(event) => setSelectedPlan(event.target.value)}
            className="h-10 rounded-lg border border-white/[0.1] bg-[#121214] px-3 text-sm text-zinc-100"
          >
            {(plansQuery.data ?? []).map((plan) => (
              <option key={plan.key} value={plan.key}>
                {plan.displayName}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={nextPlan === user.plan.key}
            onClick={() => setConfirmOpen(true)}
            className="inline-flex h-10 items-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950 disabled:opacity-40"
          >
            Change plan
          </button>
        </div>
      </div>
      {confirmOpen ? (
        <AdminConfirm
          title="Change this user's plan?"
          body={planChangeWarning(user, nextPlan, plansQuery.data ?? [])}
          confirmLabel="Change plan"
          pending={changePlan.isPending}
          onClose={() => setConfirmOpen(false)}
          onConfirm={() => {
            setError(null);
            changePlan.mutate(
              { userId: user.id, plan: nextPlan },
              {
                onSuccess: () => setConfirmOpen(false),
                onError: (err) => setError(getApiErrorMessage(err)),
              },
            );
          }}
        />
      ) : null}
      <div className="text-sm text-zinc-500">
        Created {formatWhen(user.createdAt)} · Deployments {user.deployments.total} ·
        Running {user.deployments.running} · Failed {user.deployments.failed}
      </div>
      <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-white/[0.06] text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Project</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Deployments</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] text-zinc-300">
            {user.projects.length === 0 ? (
              <tr>
                <td className="px-4 py-6 text-zinc-500" colSpan={3}>
                  No projects.
                </td>
              </tr>
            ) : (
              user.projects.map((project) => (
                <tr key={project.id}>
                  <td className="px-4 py-3">
                    <Link
                      href={`/admin/projects/${project.id}`}
                      className="text-zinc-100 hover:underline"
                    >
                      {project.name}
                    </Link>
                  </td>
                  <td className="px-4 py-3">
                    {project.latestStatus ? (
                      <DeploymentStatusBadge status={project.latestStatus} />
                    ) : (
                      "—"
                    )}
                  </td>
                  <td className="px-4 py-3 font-mono">{project.deploymentCount}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-sm text-zinc-100">{value}</div>
    </div>
  );
}

function planChangeWarning(
  user: {
    plan: { displayName: string };
    usage: { projects: number; storageBytes: number };
  },
  planKey: string,
  plans: Array<{
    key: string;
    displayName: string;
    limits: { maxProjects: number; maxTotalStorageBytes: number };
  }>,
): string {
  const target = plans.find((plan) => plan.key === planKey);
  const name = target?.displayName ?? planKey;
  let body = `Change this user's plan from ${user.plan.displayName} to ${name}?`;
  if (target && user.usage.projects > target.limits.maxProjects) {
    body += `\n\nThis user currently has ${user.usage.projects} projects. The ${name} plan allows ${target.limits.maxProjects}. Existing projects will remain, but new projects may be blocked.`;
  }
  if (target && user.usage.storageBytes > target.limits.maxTotalStorageBytes) {
    body += `\n\nCurrent storage is above the ${name} limit. Existing data remains; new uploads may be blocked.`;
  }
  return body;
}
