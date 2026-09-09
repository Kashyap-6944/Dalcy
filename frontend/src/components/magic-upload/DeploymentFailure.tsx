"use client";

import { motion } from "framer-motion";
import { RotateCcw, XCircle } from "lucide-react";
import { DeploymentLogs } from "@/components/dashboard/DeploymentLogs";
import { ExpandableSection } from "@/components/magic-upload/ExpandableSection";
import { ProgressTimeline } from "@/components/magic-upload/ProgressTimeline";
import { Button } from "@/components/ui/Button";
import {
  humanizeDeploymentError,
  resolveActiveStageIndex,
  stageStates,
} from "@/lib/progress-stages";
import type { DeploymentActivity } from "@/types/activity";
import type {
  DeploymentFailureInfo,
  DeploymentStatus,
} from "@/types/deployment";

interface DeploymentFailureProps {
  reason?: string | null;
  failure?: DeploymentFailureInfo | null;
  deploymentId?: string | null;
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
  onRetry: () => void;
}

export function DeploymentFailure({
  reason,
  failure,
  deploymentId,
  status,
  activities = [],
  onRetry,
}: DeploymentFailureProps) {
  const activeIndex = resolveActiveStageIndex({
    phase: "failed",
    status,
    activities,
  });
  const states = stageStates(activeIndex, true);
  const title = failure?.title ?? "Your application could not go live";
  const explanation =
    failure?.explanation ?? humanizeDeploymentError(reason);
  const hint = failure?.hint;
  const stage = failure?.stage;

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -12 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto w-full max-w-lg"
    >
      <div className="mb-8 text-center">
        <div className="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-full bg-red-400/10">
          <XCircle className="h-7 w-7 text-red-300" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 md:text-3xl">
          {title}
        </h1>
        {stage && (
          <p className="mt-2 text-xs font-medium uppercase tracking-[0.16em] text-zinc-500">
            {stage}
          </p>
        )}
        <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-zinc-400">
          {explanation}
        </p>
        {hint && (
          <p className="mx-auto mt-3 max-w-md text-sm leading-relaxed text-zinc-500">
            {hint}
          </p>
        )}
      </div>

      <div className="mb-8">
        <ProgressTimeline states={states} />
      </div>

      <div className="flex justify-center">
        <Button size="lg" onClick={onRetry}>
          <RotateCcw className="h-4 w-4" />
          Publish again
        </Button>
      </div>

      {deploymentId && (
        <div className="mt-10 text-left">
          <ExpandableSection title="View build logs">
            <DeploymentLogs deploymentId={deploymentId} />
          </ExpandableSection>
        </div>
      )}
    </motion.div>
  );
}
