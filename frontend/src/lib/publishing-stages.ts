import type { DeploymentActivity } from "@/types/activity";
import type { DeploymentLog } from "@/types/deployment-log";
import type { DeploymentStatus } from "@/types/deployment";

/** User-facing publish stages mapped from real registry + activity events. */
export const PUBLISHING_STAGES = [
  "Upload received",
  "Project analyzed",
  "Preparing runtime",
  "Building application",
  "Starting application",
  "Checking health",
  "Publishing link",
] as const;

export type PublishingStageId = (typeof PUBLISHING_STAGES)[number];

export type PublishingStageState =
  | "pending"
  | "active"
  | "complete"
  | "failed";

const STAGE_ETA_MS: number[] = [
  3_000,
  2_000,
  3_000,
  70_000,
  4_000,
  8_000,
  0,
];

const ACTIVITY_STAGE_INDEX: Record<string, number> = {
  UPLOAD_STARTED: 0,
  UPLOAD_COMPLETED: 0,
  PROJECT_ANALYSIS_STARTED: 1,
  PROJECT_ANALYZED: 1,
  RUNTIME_PLANNING_STARTED: 2,
  RUNTIME_PLANNED: 2,
  DOCKERFILE_GENERATION_STARTED: 2,
  DOCKERFILE_GENERATED: 2,
  BUILD_QUEUED: 3,
  DOCKER_BUILD_STARTED: 3,
  DOCKER_BUILD_COMPLETED: 4,
  CONTAINER_STARTING: 4,
  CONTAINER_RUNNING: 5,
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

export function resolvePublishingStageIndex(input: {
  phase?: "uploading" | "deploying" | "complete" | "failed";
  status?: DeploymentStatus | null;
  activities?: DeploymentActivity[];
  logs?: DeploymentLog[];
}): number {
  if (input.phase === "uploading") return 0;
  if (input.phase === "complete") return PUBLISHING_STAGES.length - 1;

  const index = resolveFromSignals(input.status, input.activities);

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

export function isBuildQueued(activities?: DeploymentActivity[]): boolean {
  const latest = [...(activities ?? [])].reverse()[0];
  return latest?.stage === "BUILD_QUEUED";
}

export function progressHeadline(input: {
  failed?: boolean;
  queued?: boolean;
  framework?: string | null;
  activeIndex: number;
}): string {
  if (input.failed) {
    return "Publishing interrupted";
  }
  if (input.queued) {
    return "Waiting for available build capacity";
  }
  if (input.activeIndex === 1 && input.framework) {
    return `Framework detected: ${frameworkLabel(input.framework)}`;
  }
  return PUBLISHING_STAGES[input.activeIndex] ?? "Publishing";
}

function frameworkLabel(framework: string): string {
  const labels: Record<string, string> = {
    nextjs: "Next.js",
    "react-vite": "React + Vite",
    "express-vite": "Express + Vite",
    express: "Express",
    nestjs: "NestJS",
    fastify: "Fastify",
    fastapi: "FastAPI",
    flask: "Flask",
    "flask-spa": "Flask + SPA",
    "vue-cli": "Vue",
  };
  return labels[framework] ?? framework;
}

export function latestMeaningfulProgress(
  activities: DeploymentActivity[] = [],
  logs: DeploymentLog[] = [],
): string | null {
  const queued = [...activities].reverse().find((item) => item.stage === "BUILD_QUEUED");
  if (queued && !activities.some((item) => item.stage === "DOCKER_BUILD_STARTED")) {
    return "Waiting for available build capacity";
  }

  const system = [...logs]
    .reverse()
    .find(
      (log) =>
        (log.source === "SYSTEM" || log.level === "SUCCESS" || log.level === "ERROR") &&
        log.message.trim() &&
        !log.message.toLowerCase().includes("session_secret") &&
        !log.message.toLowerCase().includes("password="),
    );
  if (system) {
    return clipProgress(system.message);
  }

  const docker = [...logs]
    .reverse()
    .find((log) => /step \d+|exporting|naming to|built successfully/i.test(log.message));
  return docker ? clipProgress(docker.message) : null;
}

function clipProgress(value: string): string {
  const cleaned = value.replace(/^\[Deployment [^\]]+\]\s*/, "").trim();
  return cleaned.length > 96 ? `${cleaned.slice(0, 93)}…` : cleaned;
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

export function estimateRemainingMs(activeIndex: number): number | null {
  if (activeIndex >= PUBLISHING_STAGES.length - 1) return null;

  let total = 0;
  for (let i = activeIndex; i < STAGE_ETA_MS.length - 1; i += 1) {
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
