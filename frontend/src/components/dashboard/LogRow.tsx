import { LogLevelBadge } from "@/components/dashboard/LogLevelBadge";
import type {
  DeploymentLog,
  DeploymentLogSource,
} from "@/types/deployment-log";

const sourceStyles: Record<DeploymentLogSource, string> = {
  SYSTEM: "text-zinc-400",
  UPLOAD: "text-violet-300",
  ANALYZER: "text-cyan-300",
  PLANNER: "text-indigo-300",
  DOCKER: "text-blue-300",
  CONTAINER: "text-emerald-300",
  APPLICATION: "text-fuchsia-300",
};

function formatTimestamp(timestamp: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  }).format(new Date(timestamp));
}

export function LogRow({ log }: { log: DeploymentLog }) {
  return (
    <li className="grid grid-cols-[68px_56px_78px_minmax(0,1fr)] items-start gap-2 border-b border-white/[0.035] px-3 py-2 last:border-0">
      <time
        dateTime={log.timestamp}
        className="pt-0.5 text-[10px] text-zinc-600"
      >
        {formatTimestamp(log.timestamp)}
      </time>
      <LogLevelBadge level={log.level} />
      <span
        className={`pt-0.5 text-[9px] font-semibold tracking-wide ${sourceStyles[log.source]}`}
      >
        {log.source}
      </span>
      <span className="whitespace-pre-wrap break-words text-[11px] leading-4 text-zinc-300">
        {log.message}
      </span>
    </li>
  );
}
