import { DeploymentActions } from "@/components/dashboard/DeploymentActions";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import type { Deployment } from "@/types/deployment";

interface DeploymentRowProps {
  deployment: Deployment;
  restarting: boolean;
  stopping: boolean;
  deleting: boolean;
  onSelect: (deploymentId: string) => void;
  onRestart: (deploymentId: string) => void;
  onStop: (deploymentId: string) => void;
  onDelete: (deploymentId: string) => void;
}

function applicationName(deployment: Deployment) {
  return (
    deployment.applicationName ??
    deployment.imageName ??
    deployment.containerName ??
    deployment.deploymentId
  );
}

function formatStartedAt(value: string | null) {
  if (!value) return "—";

  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function DeploymentRow({
  deployment,
  restarting,
  stopping,
  deleting,
  onSelect,
  onRestart,
  onStop,
  onDelete,
}: DeploymentRowProps) {
  return (
    <tr
      className="cursor-pointer border-t border-white/[0.06] transition-colors hover:bg-white/[0.025]"
      onClick={() => onSelect(deployment.deploymentId)}
    >
      <td className="px-5 py-4">
        <p className="max-w-48 truncate text-sm font-medium text-zinc-100">
          {applicationName(deployment)}
        </p>
        <p className="mt-0.5 max-w-48 truncate font-mono text-[11px] text-zinc-600">
          {deployment.deploymentId}
        </p>
      </td>
      <td className="px-5 py-4 text-sm capitalize text-zinc-400">
        {deployment.framework ?? "Unknown"}
      </td>
      <td className="px-5 py-4">
        <DeploymentStatusBadge status={deployment.status} />
      </td>
      <td className="px-5 py-4 font-mono text-sm text-zinc-400">
        {deployment.hostPort ?? "—"}
      </td>
      <td className="whitespace-nowrap px-5 py-4 text-sm text-zinc-400">
        {formatStartedAt(deployment.startedAt)}
      </td>
      <td className="px-3 py-4">
        <DeploymentActions
          deployment={deployment}
          restarting={restarting}
          stopping={stopping}
          deleting={deleting}
          onStatus={() => onSelect(deployment.deploymentId)}
          onRestart={() => onRestart(deployment.deploymentId)}
          onStop={() => onStop(deployment.deploymentId)}
          onDelete={() => onDelete(deployment.deploymentId)}
        />
      </td>
    </tr>
  );
}
