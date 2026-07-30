import type { DeploymentLogLevel } from "@/types/deployment-log";

const levelStyles: Record<DeploymentLogLevel, string> = {
  INFO: "border-blue-400/15 bg-blue-400/[0.08] text-blue-300",
  SUCCESS:
    "border-emerald-400/15 bg-emerald-400/[0.08] text-emerald-300",
  WARNING: "border-amber-400/15 bg-amber-400/[0.08] text-amber-300",
  ERROR: "border-red-400/15 bg-red-400/[0.08] text-red-300",
};

export function LogLevelBadge({ level }: { level: DeploymentLogLevel }) {
  return (
    <span
      className={`inline-flex rounded border px-1.5 py-0.5 text-[9px] font-semibold ${levelStyles[level]}`}
    >
      {level}
    </span>
  );
}
