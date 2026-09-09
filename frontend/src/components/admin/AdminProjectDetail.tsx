"use client";

import Link from "next/link";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { useAdminProject } from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { formatWhen } from "./AdminTable";

export function AdminProjectDetail({ projectId }: { projectId: string }) {
  const userQuery = useCurrentUser();
  const detailQuery = useAdminProject(projectId, isAdminUser(userQuery.data));
  const project = detailQuery.data;

  if (detailQuery.isPending) {
    return <p className="text-sm text-zinc-500">Loading project…</p>;
  }

  if (!project) {
    return <p className="text-sm text-red-300">Project not found.</p>;
  }

  return (
    <div className="space-y-6">
      <Link href="/admin/projects" className="text-sm text-zinc-500 hover:text-zinc-300">
        ← Projects
      </Link>
      <div>
        <h2 className="text-xl font-semibold text-zinc-50">{project.name}</h2>
        <a
          href={project.publicUrl}
          target="_blank"
          rel="noreferrer"
          className="mt-1 inline-block text-sm text-[#8eb4ff] hover:underline"
        >
          {project.publicUrl}
        </a>
      </div>
      <div className="text-sm text-zinc-400">
        Owner{" "}
        <Link href={`/admin/users/${project.owner.id}`} className="text-zinc-200 hover:underline">
          {project.owner.name}
        </Link>{" "}
        ({project.owner.email}) · Latest{" "}
        {project.latestStatus ? (
          <DeploymentStatusBadge status={project.latestStatus} />
        ) : (
          "—"
        )}{" "}
        · {project.deploymentCount} deployments
      </div>
      {project.description ? (
        <p className="text-sm text-zinc-500">{project.description}</p>
      ) : null}
      <div className="overflow-x-auto rounded-2xl border border-white/[0.08]">
        <table className="min-w-full text-left text-sm">
          <thead className="border-b border-white/[0.06] text-xs uppercase text-zinc-500">
            <tr>
              <th className="px-4 py-3">Deployment</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3">Created</th>
              <th className="px-4 py-3">Failure</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/[0.05] text-zinc-300">
            {project.deployments.map((deployment) => (
              <tr key={deployment.id}>
                <td className="px-4 py-3">
                  <Link
                    href={`/admin/deployments/${deployment.id}`}
                    className="font-mono text-zinc-100 hover:underline"
                  >
                    #{deployment.deploymentNumber ?? "—"}
                  </Link>
                </td>
                <td className="px-4 py-3">
                  <DeploymentStatusBadge status={deployment.status} />
                </td>
                <td className="px-4 py-3 text-zinc-500">
                  {formatWhen(deployment.createdAt)}
                </td>
                <td className="px-4 py-3 text-red-300">
                  {deployment.failureStage ?? deployment.failureSummary ?? "—"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
