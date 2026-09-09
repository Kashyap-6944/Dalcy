"use client";

import { motion } from "framer-motion";
import Link from "next/link";
import { PublishingAnimation } from "@/components/publishing/PublishingAnimation";
import { PublishingBuildLogs } from "@/components/publishing/PublishingBuildLogs";
import { PublishingFooter } from "@/components/publishing/PublishingFooter";
import { PublishingHeader } from "@/components/publishing/PublishingHeader";
import { PublishingTimeline } from "@/components/publishing/PublishingTimeline";
import {
  estimateRemainingMs,
  isBuildQueued,
  latestMeaningfulProgress,
  progressHeadline,
  publishingStageStates,
  resolvePublishingStageIndex,
} from "@/lib/publishing-stages";
import { hoverLift, transition } from "@/lib/publishing-motion";
import type { DeploymentActivity } from "@/types/activity";
import type { DeploymentLog } from "@/types/deployment-log";
import type { DeploymentStatus } from "@/types/deployment";

interface PublishingExperienceProps {
  applicationName?: string | null;
  fileName?: string | null;
  framework?: string | null;
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
  logs?: DeploymentLog[];
  phase?: "uploading" | "deploying";
  failed?: boolean;
  /** Freeze the log stream and show Build Complete. */
  buildComplete?: boolean;
}

/**
 * Full-screen Publishing Experience.
 * Driven entirely by existing status + Activity + Logs APIs — no second pipeline.
 */
export function PublishingExperience({
  applicationName,
  fileName,
  framework,
  status,
  activities = [],
  logs = [],
  phase = "deploying",
  failed = false,
  buildComplete = false,
}: PublishingExperienceProps) {
  const activeIndex = resolvePublishingStageIndex({
    phase: buildComplete ? "complete" : failed ? "failed" : phase,
    status: buildComplete ? "RUNNING" : status,
    activities,
    logs,
  });
  const states = publishingStageStates(activeIndex, failed);
  const etaMs =
    failed || buildComplete ? null : estimateRemainingMs(activeIndex);
  const queued = isBuildQueued(activities);
  const headline = progressHeadline({
    failed,
    queued,
    framework,
    activeIndex,
  });
  const progressLine = latestMeaningfulProgress(activities, logs);

  return (
    <div className="relative min-h-screen overflow-hidden bg-[var(--bg)]">
      <PublishingAnimation />

      <header className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-6 py-6">
        <motion.div whileHover={hoverLift} transition={transition.fast}>
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4]">
              <svg width="14" height="14" viewBox="0 0 14 14" fill="none">
                <path
                  d="M3 7h8M7 3l4 4-4 4"
                  stroke="white"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </div>
            <span className="text-[15px] font-semibold tracking-tight text-zinc-100">
              Publy
            </span>
          </Link>
        </motion.div>

        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={transition.base}
          className="flex items-center gap-2 text-xs text-zinc-500"
        >
          <motion.span
            className={`h-1.5 w-1.5 rounded-full ${
              buildComplete ? "bg-[#3dd68c]" : "bg-[#5b8def]"
            }`}
            animate={
              buildComplete
                ? { opacity: 1 }
                : { opacity: [0.45, 1, 0.45] }
            }
            transition={
              buildComplete
                ? transition.fast
                : { duration: 1.6, repeat: Infinity, ease: "easeInOut" }
            }
          />
          <motion.span
            key={buildComplete ? "published" : "live"}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={transition.fast}
          >
            {buildComplete ? "Published" : "Live publish"}
          </motion.span>
        </motion.div>
      </header>

      <main className="relative z-10 mx-auto flex min-h-[calc(100vh-88px)] max-w-xl flex-col justify-center px-6 pb-16">
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -6 }}
          transition={transition.slow}
        >
          <PublishingHeader
            applicationName={applicationName}
            fileName={fileName}
            headline={headline}
            activeIndex={activeIndex}
            etaMs={etaMs}
            failed={failed}
            queued={queued}
          />

          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ ...transition.slow, delay: 0.05 }}
            className="rounded-3xl border border-white/[0.07] bg-white/[0.02] px-5 py-7 shadow-[0_0_80px_-40px_rgba(91,141,239,0.55)] backdrop-blur-sm md:px-8"
          >
            <p className="mb-5 text-[11px] font-medium uppercase tracking-[0.18em] text-zinc-500">
              Deployment progress
            </p>
            <PublishingTimeline states={states} />
            <PublishingBuildLogs
              logs={logs}
              frozen={buildComplete || failed}
              complete={buildComplete}
              summary={queued ? "Queued — waiting for build capacity" : progressLine}
            />
          </motion.div>

          <PublishingFooter detail={buildComplete ? null : progressLine} />
        </motion.div>
      </main>
    </div>
  );
}
