import type { DeploymentStatus } from "@/types/deployment";

const statusStyles: Record<DeploymentStatus, string> = {
  RUNNING: "border-emerald-400/20 bg-emerald-400/10 text-emerald-300",
  STOPPED: "border-zinc-500/20 bg-zinc-500/10 text-zinc-400",
  FAILED: "border-red-400/20 bg-red-400/10 text-red-300",
  BUILDING: "border-amber-400/20 bg-amber-400/10 text-amber-300",
  UPLOADED: "border-blue-400/20 bg-blue-400/10 text-blue-300",
  ANALYZED: "border-blue-400/20 bg-blue-400/10 text-blue-300",
  PLANNED: "border-violet-400/20 bg-violet-400/10 text-violet-300",
  DELETED: "border-zinc-500/20 bg-zinc-500/10 text-zinc-500",
};

export function DeploymentStatusBadge({
  status,
}: {
  status: DeploymentStatus;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold tracking-wide ${statusStyles[status]}`}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" />
      {status}
    </span>
  );
}
