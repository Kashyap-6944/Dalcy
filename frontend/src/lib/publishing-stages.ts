import type { DeploymentActivity } from "@/types/activity";
import type { DeploymentLog } from "@/types/deployment-log";
import type { DeploymentStatus } from "@/types/deployment";

/** Sprint 1 Publishing Experience stages — shown live while Publy publishes. */
export const PUBLISHING_STAGES = [
  "Upload",
  "Framework Detection",
  "Runtime Planning",
  "Dockerfile Generation",
  "Dependency Installation",
  "Docker Build",
  "Container Start",
  "HTTP Health Check",
  "Published",
] as const;

export type PublishingStageId = (typeof PUBLISHING_STAGES)[number];

export type PublishingStageState =
  | "pending"
  | "active"
  | "complete"
  | "failed";

/** Typical stage durations (ms) for ETA — tuned to local Docker publishes. */
const STAGE_ETA_MS: number[] = [
  3_000, // Upload
  2_000, // Framework Detection
  1_500, // Runtime Planning
  1_500, // Dockerfile Generation
  25_000, // Dependency Installation
  45_000, // Docker Build
  4_000, // Container Start
  8_000, // HTTP Health Check
  0, // Published
];

/**
 * Activity → active stage index.
 * *_COMPLETED / success events advance the pointer to the next stage.
 */
const ACTIVITY_STAGE_INDEX: Record<string, number> = {
  UPLOAD_STARTED: 0,
  UPLOAD_COMPLETED: 1,
  PROJECT_ANALYSIS_STARTED: 1,
  PROJECT_ANALYZED: 2,
  RUNTIME_PLANNING_STARTED: 2,
  RUNTIME_PLANNED: 3,
  DOCKERFILE_GENERATION_STARTED: 3,
  DOCKERFILE_GENERATED: 4,
  DOCKER_BUILD_STARTED: 4,
  DOCKER_BUILD_COMPLETED: 6,
  CONTAINER_STARTING: 6,
  CONTAINER_RUNNING: 7,
  HEALTH_CHECK_PASSED: 8,
  DEPLOYMENT_COMPLETED: 8,
};

const STATUS_STAGE_INDEX: Record<DeploymentStatus, number> = {
  UPLOADED: 0,
  ANALYZED: 1,
  PLANNED: 3,
  BUILDING: 4,
  RUNNING: 8,
  STOPPED: 8,
  FAILED: -1,
  DELETED: -1,
};

export function resolvePublishingStageIndex(input: {
  phase?: "uploading" | "deploying" | "complete" | "failed";
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
  logs?: DeploymentLog[];
}): number {
  if (input.phase === "uploading") return 0;
  if (input.phase === "complete") return PUBLISHING_STAGES.length - 1;

  let index = resolveFromSignals(input.status, input.activities);

  // Split Docker build into install → image build using live DOCKER logs.
  if (index === 4 && looksLikeImageBuild(input.logs)) {
    index = 5;
  }

  if (input.phase === "failed") {
    return Math.max(0, index);
  }

  return index;
}

function resolveFromSignals(
  status?: DeploymentStatus | null,
  activities?: DeploymentActivity[],
): number {
  let index = 0;

  if (status && STATUS_STAGE_INDEX[status] >= 0) {
    index = Math.max(index, STATUS_STAGE_INDEX[status]);
  }

  for (const activity of activities ?? []) {
    const mapped = ACTIVITY_STAGE_INDEX[activity.stage];
    if (mapped !== undefined) {
      index = Math.max(index, mapped);
    }
  }

  return index;
}

function looksLikeImageBuild(logs?: DeploymentLog[]): boolean {
  if (!logs?.length) return false;

  const dockerLines = logs.filter((log) => log.source === "DOCKER");
  if (dockerLines.length < 4) return false;

  return dockerLines.some((log) => {
    const message = log.message.toLowerCase();
    return (
      message.includes("exporting to image") ||
      message.includes("writing image") ||
      message.includes("naming to") ||
      message.includes("done") ||
      (message.includes("step ") && dockerLines.length >= 8)
    );
  });
}

export function publishingStageStates(
  activeIndex: number,
  failed: boolean,
): PublishingStageState[] {
  const last = PUBLISHING_STAGES.length - 1;

  return PUBLISHING_STAGES.map((_, index) => {
    if (failed && index === activeIndex) return "failed";
    if (index < activeIndex) return "complete";
    if (index === activeIndex) {
      if (failed) return "failed";
      return index === last ? "complete" : "active";
    }
    return "pending";
  });
}

/**
 * Rough ETA from remaining stages. Returns null when finished or unknown.
 */
export function estimateRemainingMs(activeIndex: number): number | null {
  if (activeIndex >= PUBLISHING_STAGES.length - 1) return null;

  let total = 0;
  for (let i = activeIndex; i < STAGE_ETA_MS.length - 1; i += 1) {
    // Assume the active stage is ~40% done on average.
    total += i === activeIndex ? STAGE_ETA_MS[i] * 0.6 : STAGE_ETA_MS[i];
  }

  return Math.max(1_000, Math.round(total));
}

export function formatEta(ms: number | null): string | null {
  if (ms === null) return null;
  const seconds = Math.ceil(ms / 1000);
  if (seconds < 60) return `About ${seconds}s remaining`;
  const minutes = Math.ceil(seconds / 60);
  return `About ${minutes} min remaining`;
}
