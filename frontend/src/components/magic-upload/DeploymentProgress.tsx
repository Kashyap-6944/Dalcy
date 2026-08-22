"use client";

import { motion } from "framer-motion";
import { ProgressTimeline } from "@/components/magic-upload/ProgressTimeline";
import {
  resolveActiveStageIndex,
  stageStates,
  type ProgressStageState,
} from "@/lib/progress-stages";
import type { DeploymentActivity } from "@/types/activity";
import type { DeploymentStatus } from "@/types/deployment";

interface DeploymentProgressProps {
  applicationName?: string | null;
  fileName?: string | null;
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
  phase?: "uploading" | "deploying";
}

export function DeploymentProgress({
  applicationName,
  fileName,
  status,
  activities = [],
  phase = "deploying",
}: DeploymentProgressProps) {
  const activeIndex = resolveActiveStageIndex({
    phase,
    status,
    activities,
  });
  const states: ProgressStageState[] = stageStates(activeIndex, false);
  const label = applicationName || fileName || "your application";

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-lg"
    >
      <div className="mb-10 text-center">
        <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
          Publishing
        </p>
        <h1 className="mt-3 text-2xl font-semibold tracking-tight text-zinc-50 md:text-3xl">
          Getting {label} live
        </h1>
        <p className="mt-3 text-sm text-zinc-500">
          Sit tight — Publy is handling the rest.
        </p>
      </div>

      <ProgressTimeline states={states} />
    </motion.div>
  );
}
