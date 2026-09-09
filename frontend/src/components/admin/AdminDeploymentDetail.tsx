"use client";

import type { ReactNode } from "react";
import { useState } from "react";
import Link from "next/link";
import { formatBytes } from "@/api/accountApi";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import {
  useAdminDeployment,
  useRestartAdminDeployment,
  useStopAdminDeployment,
} from "@/hooks/useAdmin";
import { useCurrentUser } from "@/hooks/useAuth";
import { isAdminUser } from "@/lib/admin";
import { AdminConfirm } from "./AdminConfirm";
import { formatWhen } from "./AdminTable";

export function AdminDeploymentDetail({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const userQuery = useCurrentUser();
  const detailQuery = useAdminDeployment(
    deploymentId,
    isAdminUser(userQuery.data),
  );
  const stop = useStopAdminDeployment();
  const restart = useRestartAdminDeployment();
  const [confirm, setConfirm] = useState<"stop" | "restart" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const deployment = detailQuery.data;

  if (detailQuery.isPending) {
    return <p className="text-sm text-zinc-500">Loading deployment…</p>;
  }

  if (!deployment) {
    return <p className="text-sm text-red-300">Deployment not found.</p>;
  }

  const runtime = deployment.runtime;
  const canStop = deployment.status === "RUNNING";
  const canRestart =
    Boolean(runtime.containerId) &&
    (deployment.status === "RUNNING" ||
      deployment.status === "STOPPED" ||
      deployment.status === "FAILED");

  return (
    <div className="space-y-6">
      <Link
        href="/admin/deployments"
        className="text-sm text-zinc-500 hover:text-zinc-300"
      >
        ← Deployments
      </Link>
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="font-mono text-xl text-zinc-50">{deployment.id}</h2>
        <DeploymentStatusBadge status={deployment.status} />
      </div>
      {error ? <p className="text-sm text-red-300">{error}</p> : null}
      {(canStop || canRestart) && (
        <div className="flex flex-wrap gap-3">
          {canStop ? (
            <button
              type="button"
              onClick={() => setConfirm("stop")}
              className="inline-flex h-10 items-center rounded-lg border border-white/[0.1] px-4 text-sm text-zinc-200"
            >
              Stop
            </button>
          ) : null}
          {canRestart ? (
            <button
              type="button"
              onClick={() => setConfirm("restart")}
              className="inline-flex h-10 items-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950"
            >
              Restart
            </button>
          ) : null}
        </div>
      )}
      {confirm ? (
        <AdminConfirm
          title={confirm === "stop" ? "Stop this deployment?" : "Restart this deployment?"}
          body={
            confirm === "stop"
              ? "This uses the same stop path as the owner. The public URL stays, but the app will go offline."
              : "This uses the same restart path as the owner. The public URL is preserved."
          }
          confirmLabel={confirm === "stop" ? "Stop" : "Restart"}
          pending={stop.isPending || restart.isPending}
          onClose={() => setConfirm(null)}
          onConfirm={() => {
            setError(null);
            const mutation = confirm === "stop" ? stop : restart;
            mutation.mutate(deployment.id, {
              onSuccess: () => setConfirm(null),
              onError: (err) => setError(getApiErrorMessage(err)),
            });
          }}
        />
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Stat
          label="Project"
          value={
            deployment.project ? (
              <Link
                href={`/admin/projects/${deployment.project.id}`}
                className="hover:underline"
              >
                {deployment.project.name}
              </Link>
            ) : (
              "—"
            )
          }
        />
        <Stat
          label="Owner"
          value={
            deployment.owner ? (
              <Link
                href={`/admin/users/${deployment.owner.id}`}
                className="hover:underline"
              >
                {deployment.owner.email}
              </Link>
            ) : (
              "—"
            )
          }
        />
        <Stat label="Number" value={`#${deployment.deploymentNumber ?? "—"}`} />
        <Stat label="Upload size" value={formatBytes(deployment.uploadSizeBytes)} />
        <Stat label="Created" value={formatWhen(deployment.createdAt)} />
        <Stat label="Completed" value={formatWhen(deployment.completedAt)} />
      </div>
      {deployment.failureSummary ? (
        <div className="rounded-2xl border border-red-400/15 bg-red-400/[0.06] px-4 py-3 text-sm text-red-200">
          <div className="text-xs uppercase tracking-wide text-red-300/80">
            {deployment.failureStage ?? "Failure"}
          </div>
          <p className="mt-1">{deployment.failureSummary}</p>
        </div>
      ) : null}
      <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4 text-sm text-zinc-400">
        <div className="text-xs uppercase tracking-wide text-zinc-500">Runtime</div>
        <dl className="mt-3 grid gap-2 sm:grid-cols-2">
          <Row label="Framework" value={runtime.framework} />
          <Row label="Runtime" value={runtime.runtime} />
          <Row label="Image" value={runtime.imageName} />
          <Row label="Container" value={runtime.containerId} />
          <Row label="Host port" value={runtime.hostPort?.toString() ?? null} />
          <Row label="Start" value={runtime.startCommand} />
        </dl>
      </div>
      {deployment.project ? (
        <a
          href={deployment.project.publicUrl}
          target="_blank"
          rel="noreferrer"
          className="text-sm text-[#8eb4ff] hover:underline"
        >
          {deployment.project.publicUrl}
        </a>
      ) : null}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
      <div className="text-xs uppercase tracking-wide text-zinc-500">{label}</div>
      <div className="mt-1 text-sm text-zinc-100">{value}</div>
    </div>
  );
}

function Row({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-zinc-500">{label}</dt>
      <dd className="font-mono text-zinc-200">{value ?? "—"}</dd>
    </div>
  );
}
