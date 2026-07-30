"use client";

import {
  CheckCircle2,
  Circle,
  LoaderCircle,
  TriangleAlert,
  XCircle,
  type LucideIcon,
} from "lucide-react";
import { useDeploymentActivity } from "@/hooks/useDeploymentActivity";
import type { ActivityLevel } from "@/types/activity";

const levelPresentation: Record<
  ActivityLevel,
  { Icon: LucideIcon; iconClass: string; lineClass: string }
> = {
  SUCCESS: {
    Icon: CheckCircle2,
    iconClass: "text-emerald-300",
    lineClass: "bg-emerald-400/20",
  },
  INFO: {
    Icon: Circle,
    iconClass: "fill-blue-400/20 text-blue-300",
    lineClass: "bg-blue-400/20",
  },
  WARNING: {
    Icon: TriangleAlert,
    iconClass: "text-amber-300",
    lineClass: "bg-amber-400/20",
  },
  ERROR: {
    Icon: XCircle,
    iconClass: "text-red-300",
    lineClass: "bg-red-400/20",
  },
};

function formatTime(timestamp: string) {
  return new Intl.DateTimeFormat(undefined, {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
  }).format(new Date(timestamp));
}

function formatStage(stage: string) {
  return stage.toLowerCase().replaceAll("_", " ");
}

export function ActivityTimeline({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const activityQuery = useDeploymentActivity(deploymentId);

  if (activityQuery.isPending) {
    return (
      <div className="flex min-h-48 items-center justify-center">
        <LoaderCircle className="h-5 w-5 animate-spin text-zinc-500" />
      </div>
    );
  }

  if (activityQuery.isError) {
    return (
      <div className="flex min-h-48 flex-col items-center justify-center rounded-xl border border-red-400/10 bg-red-400/[0.03] px-5 text-center">
        <XCircle className="mb-3 h-6 w-6 text-red-300" />
        <p className="text-sm font-medium text-zinc-200">
          Unable to load activity.
        </p>
        <button
          onClick={() => activityQuery.refetch()}
          className="mt-3 rounded-lg border border-white/[0.1] px-3 py-1.5 text-xs font-medium text-zinc-300 transition-colors hover:bg-white/[0.05]"
        >
          Retry
        </button>
      </div>
    );
  }

  if (activityQuery.data.length === 0) {
    return (
      <div className="flex min-h-48 items-center justify-center rounded-xl border border-dashed border-white/[0.08] text-sm text-zinc-600">
        No activity recorded.
      </div>
    );
  }

  return (
    <ol className="space-y-0" aria-label="Deployment activity">
      {activityQuery.data.map((activity, index) => {
        const { Icon, iconClass, lineClass } =
          levelPresentation[activity.level];
        const isLast = index === activityQuery.data.length - 1;

        return (
          <li
            key={activity.id}
            className="grid grid-cols-[72px_24px_1fr] gap-3"
          >
            <time
              dateTime={activity.timestamp}
              className="pt-0.5 font-mono text-[10px] text-zinc-600"
            >
              {formatTime(activity.timestamp)}
            </time>
            <div className="flex flex-col items-center">
              <Icon className={`h-4 w-4 shrink-0 ${iconClass}`} />
              {!isLast && (
                <span className={`my-1 h-full min-h-8 w-px ${lineClass}`} />
              )}
            </div>
            <div className={isLast ? "pb-0" : "pb-5"}>
              <p className="text-sm leading-4 text-zinc-200">
                {activity.message}
              </p>
              <p className="mt-1 text-[10px] capitalize tracking-wide text-zinc-600">
                {formatStage(activity.stage)}
              </p>
            </div>
          </li>
        );
      })}
    </ol>
  );
}
