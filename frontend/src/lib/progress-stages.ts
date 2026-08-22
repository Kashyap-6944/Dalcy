import type { DeploymentActivity } from "@/types/activity";
import type { DeploymentStatus } from "@/types/deployment";

/** User-facing Magic Upload pipeline stages. */
export const PROGRESS_STAGES = [
  "Uploading",
  "Analyzing",
  "Planning",
  "Building",
  "Starting",
  "Health Check",
  "Deployment Complete",
] as const;

export type ProgressStage = (typeof PROGRESS_STAGES)[number];

export type ProgressStageState = "pending" | "active" | "complete" | "failed";

/** Activity stages that advance the timeline (ordered). */
const ACTIVITY_STAGE_INDEX: Record<string, number> = {
  UPLOAD_STARTED: 0,
  UPLOAD_COMPLETED: 0,
  PROJECT_ANALYSIS_STARTED: 1,
  PROJECT_ANALYZED: 1,
  RUNTIME_PLANNING_STARTED: 2,
  RUNTIME_PLANNED: 2,
  DOCKERFILE_GENERATION_STARTED: 3,
  DOCKERFILE_GENERATED: 3,
  DOCKER_BUILD_STARTED: 3,
  DOCKER_BUILD_COMPLETED: 3,
  CONTAINER_STARTING: 4,
  CONTAINER_RUNNING: 4,
  HEALTH_CHECK_PASSED: 5,
  DEPLOYMENT_COMPLETED: 6,
};

const STATUS_STAGE_INDEX: Record<DeploymentStatus, number> = {
  UPLOADED: 0,
  ANALYZED: 1,
  PLANNED: 2,
  BUILDING: 3,
  RUNNING: 6,
  STOPPED: 6,
  FAILED: -1,
  DELETED: -1,
};

/**
 * Resolve the active stage index from registry status + activity feed.
 * Prefers the furthest progress signal so UI never moves backwards.
 */
export function resolveActiveStageIndex(input: {
  phase: "uploading" | "deploying" | "complete" | "failed";
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
}): number {
  if (input.phase === "uploading") return 0;
  if (input.phase === "complete") return PROGRESS_STAGES.length - 1;
  if (input.phase === "failed") {
    return Math.max(
      0,
      resolveFromSignals(input.status, input.activities),
    );
  }

  return resolveFromSignals(input.status, input.activities);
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

export function stageStates(
  activeIndex: number,
  failed: boolean,
): ProgressStageState[] {
  return PROGRESS_STAGES.map((_, index) => {
    if (failed && index === activeIndex) return "failed";
    if (index < activeIndex) return "complete";
    if (index === activeIndex) {
      return failed ? "failed" : index === PROGRESS_STAGES.length - 1
        ? "complete"
        : "active";
    }
    return "pending";
  });
}

/** Human-readable failure copy — never surface stack traces or engine internals. */
export function humanizeDeploymentError(error: string | null | undefined): string {
  if (!error) {
    return "Something went wrong while publishing your application.";
  }

  const trimmed = error.trim();
  const lower = trimmed.toLowerCase();

  if (
    lower.includes("dockerdesktoplinuxengine") ||
    lower.includes("pipe/docker") ||
    lower.includes("docker.sock") ||
    (lower.includes("error during connect") && lower.includes("docker")) ||
    lower.includes("cannot connect to the docker daemon") ||
    lower.includes("is the docker daemon running")
  ) {
    return "Docker isn’t running. Start Docker Desktop, wait until it’s ready, then retry.";
  }

  if (
    lower.includes("no space left") ||
    lower.includes("disk quota exceeded")
  ) {
    return "Your machine is out of disk space. Free some space and retry.";
  }

  if (lower.includes("port is already allocated") || lower.includes("address already in use")) {
    return "The required port is already in use. Stop the other process and retry.";
  }

  if (
    lower.includes("health check failed") ||
    lower.includes("no healthy http response")
  ) {
    return "Your app started but never became reachable. Publy couldn’t get a healthy response in time — check that it listens on 0.0.0.0 and the configured port, then retry.";
  }

  const looksLikeStack =
    /at\s+\S+\s+\(|^\s*File\s+".+",\s+line\s+\d+/m.test(trimmed) ||
    trimmed.includes("\n    at ");

  if (looksLikeStack) {
    const firstLine = trimmed.split("\n")[0]?.trim() ?? trimmed;
    return firstLine.length > 180
      ? `${firstLine.slice(0, 177)}…`
      : firstLine || "Deployment failed. Check the logs for details.";
  }

  // Drop noisy Docker CLI prefixes like "ERROR: "
  const cleaned = trimmed.replace(/^ERROR:\s*/i, "");

  return cleaned.length > 280 ? `${cleaned.slice(0, 277)}…` : cleaned;
}
