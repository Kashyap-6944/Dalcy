import { DeploymentRow } from "@/components/dashboard/DeploymentRow";
import type { Deployment } from "@/types/deployment";

interface DeploymentTableProps {
  deployments: Deployment[];
  restartingId?: string;
  stoppingId?: string;
  deletingId?: string;
  onSelect: (deploymentId: string) => void;
  onRestart: (deploymentId: string) => void;
  onStop: (deploymentId: string) => void;
  onDelete: (deploymentId: string) => void;
}

const columns = [
  "Application",
  "Framework",
  "Status",
  "Port",
  "Started",
  "Actions",
];

export function DeploymentTable({
  deployments,
  restartingId,
  stoppingId,
  deletingId,
  onSelect,
  onRestart,
  onStop,
  onDelete,
}: DeploymentTableProps) {
  return (
    <div className="overflow-x-auto rounded-xl border border-white/[0.08] bg-[#0e0e10]/90 shadow-2xl shadow-black/20">
      <table className="w-full min-w-[1020px] border-collapse text-left">
        <thead>
          <tr className="bg-white/[0.02]">
            {columns.map((column) => (
              <th
                key={column}
                className={`px-5 py-3.5 text-[11px] font-semibold uppercase tracking-wider text-zinc-500 ${
                  column === "Actions" ? "text-right" : ""
                }`}
              >
                {column}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {deployments.map((deployment) => (
            <DeploymentRow
              key={deployment.deploymentId}
              deployment={deployment}
              restarting={restartingId === deployment.deploymentId}
              stopping={stoppingId === deployment.deploymentId}
              deleting={deletingId === deployment.deploymentId}
              onSelect={onSelect}
              onRestart={onRestart}
              onStop={onStop}
              onDelete={onDelete}
            />
          ))}
        </tbody>
      </table>
    </div>
  );
}
