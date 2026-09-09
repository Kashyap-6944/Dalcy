"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { getApiErrorMessage, startDeployment } from "@/api/deploymentApi";
import { DeploymentFailure } from "@/components/magic-upload/DeploymentFailure";
import { DeploymentSuccess } from "@/components/magic-upload/DeploymentSuccess";
import { MagicUploadShell } from "@/components/magic-upload/MagicUploadShell";
import { PublishingExperience } from "@/components/publishing/PublishingExperience";
import { PublishingSkeleton } from "@/components/publishing/PublishingSkeleton";
import { useDeployment } from "@/hooks/useDeployment";
import { useDeploymentActivity } from "@/hooks/useDeploymentActivity";
import { useDeploymentLogs } from "@/hooks/useDeploymentLogs";
import { humanizeDeploymentError } from "@/lib/progress-stages";
import { duration, easeOut, transition } from "@/lib/publishing-motion";

/** Survives React Strict Mode remounts so we only kick /run once per id. */
const kickedOffDeployments = new Set<string>();

const BUILD_COMPLETE_HOLD_MS = 1_400;

/**
 * Full-screen Publishing Experience.
 * Polls status + Activity + Logs — same APIs as the dashboard / CLI.
 * Completes with an in-place transition to Success (no hard refresh).
 */
export default function DeployProgressPage() {
  const params = useParams<{ deploymentId: string }>();
  const router = useRouter();
  const deploymentId = decodeURIComponent(params?.deploymentId ?? "");
  const [revealSuccess, setRevealSuccess] = useState(false);

  const deploymentQuery = useDeployment(deploymentId || null, {
    pollWhileActive: true,
  });
  const activityQuery = useDeploymentActivity(deploymentId);

  const deployment = deploymentQuery.data?.deployment;
  const runtime = deploymentQuery.data?.runtime ?? null;
  const activities = activityQuery.data ?? [];
  const status = deployment?.status;

  const isRunning = status === "RUNNING";
  const isTerminalFailure =
    status === "FAILED" || status === "DELETED" || deploymentQuery.isError;

  // 1s log polling while publishing; freeze once RUNNING (or failed).
  const logsQuery = useDeploymentLogs(deploymentId, {
    refetchInterval: isRunning || isTerminalFailure ? false : 1_000,
  });
  const logs = logsQuery.data ?? [];

  useEffect(() => {
    if (!deploymentId || !status) return;
    if (
      status !== "UPLOADED" &&
      status !== "ANALYZED" &&
      status !== "PLANNED"
    ) {
      return;
    }
    if (kickedOffDeployments.has(deploymentId)) return;

    kickedOffDeployments.add(deploymentId);
    void startDeployment(deploymentId).catch(() => {
      // Failure surfaces via registry status FAILED.
    });
  }, [deploymentId, status]);

  // Hold on Publishing Experience so the frozen terminal can show Build Complete.
  useEffect(() => {
    if (!isRunning) {
      setRevealSuccess(false);
      return;
    }

    const timer = window.setTimeout(() => {
      setRevealSuccess(true);
    }, BUILD_COMPLETE_HOLD_MS);

    return () => window.clearTimeout(timer);
  }, [isRunning]);

  const failedReason =
    status === "FAILED"
      ? deployment?.failure?.explanation ??
        latestFailureMessage(activities) ??
        "The deployment did not finish successfully."
      : deploymentQuery.isError
        ? humanizeDeploymentError(getApiErrorMessage(deploymentQuery.error))
        : null;

  const isTerminalSuccess = isRunning && revealSuccess;
  const isPublishing =
    Boolean(deployment) && !isTerminalSuccess && !isTerminalFailure;
  const buildComplete = isRunning && !revealSuccess;

  if (deploymentQuery.isPending && !deployment) {
    return <PublishingSkeleton />;
  }

  return (
    <AnimatePresence mode="wait">
      {isPublishing && (
        <motion.div
          key="publishing"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0, y: -6 }}
          transition={{ duration: duration.slow, ease: easeOut }}
        >
          <PublishingExperience
            applicationName={deployment?.applicationName}
            framework={deployment?.framework}
            status={
              status === "PLANNED" && kickedOffDeployments.has(deploymentId)
                ? "BUILDING"
                : status
            }
            activities={activities}
            logs={logs}
            phase="deploying"
            buildComplete={buildComplete}
          />
        </motion.div>
      )}

      {isTerminalSuccess && deployment && (
        <motion.div
          key="success"
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: duration.slow, ease: easeOut }}
        >
          <MagicUploadShell>
            <DeploymentSuccess
              deployment={deployment}
              runtime={runtime}
              onUploadAnother={() => router.push("/publish")}
            />
          </MagicUploadShell>
        </motion.div>
      )}

      {isTerminalFailure && (
        <motion.div
          key="failure"
          initial={{ opacity: 0, y: 6 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={transition.slow}
        >
          <MagicUploadShell>
            <DeploymentFailure
              reason={failedReason}
              failure={deployment?.failure}
              deploymentId={deploymentId || null}
              status={status}
              activities={activities}
              onRetry={() => router.push("/publish")}
            />
          </MagicUploadShell>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

function latestFailureMessage(
  activities: { level: string; message: string }[],
): string | null {
  const error = [...activities]
    .reverse()
    .find((activity) => activity.level === "ERROR");
  return error ? humanizeDeploymentError(error.message) : null;
}
