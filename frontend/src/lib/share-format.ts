import type { Deployment } from "@/types/deployment";
import type { Project } from "@/types/project";
import { formatFrameworkLabel } from "@/lib/share-assets";

export type ShareAvailability = "live" | "offline" | "unpublished";

export function resolveShareAvailability(input: {
  published: boolean;
  targetUrl: string | null;
  deployment?: Deployment | null;
}): ShareAvailability {
  if (!input.published) return "unpublished";
  if (input.targetUrl) return "live";
  if (input.deployment?.status === "RUNNING") return "live";
  return "offline";
}

export function formatShareStatus(availability: ShareAvailability): string {
  switch (availability) {
    case "live":
      return "Live";
    case "offline":
      return "Offline";
    case "unpublished":
      return "Not published";
  }
}

export function formatPublishedTime(value: string | null | undefined): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

export function formatBuildDuration(
  startedAt: string | null | undefined,
  completedAt: string | null | undefined,
): string {
  if (!startedAt || !completedAt) return "—";
  const ms = new Date(completedAt).getTime() - new Date(startedAt).getTime();
  if (!Number.isFinite(ms) || ms < 0) return "—";
  if (ms < 1_000) return "<1s";
  const totalSec = Math.round(ms / 1_000);
  if (totalSec < 60) return `${totalSec}s`;
  const minutes = Math.floor(totalSec / 60);
  const seconds = totalSec % 60;
  return seconds === 0 ? `${minutes}m` : `${minutes}m ${seconds}s`;
}

export function shareMetaFromResolve(input: {
  project: Project;
  deployment: Deployment | null;
  published: boolean;
  targetUrl: string | null;
}) {
  const { project, deployment, published, targetUrl } = input;
  const availability = resolveShareAvailability({
    published,
    targetUrl,
    deployment,
  });

  return {
    name: project.displayTitle || project.name,
    description: project.displayDescription || null,
    availability,
    statusLabel: formatShareStatus(availability),
    framework: project.framework
      ? formatFrameworkLabel(project.framework)
      : "—",
    deploymentNumber: deployment?.deploymentNumber
      ? `#${deployment.deploymentNumber}`
      : project.latestDeploymentNumber
        ? `#${project.latestDeploymentNumber}`
        : "—",
    buildDuration: formatBuildDuration(
      deployment?.startedAt,
      deployment?.completedAt,
    ),
    publishedTime: formatPublishedTime(
      deployment?.completedAt ?? project.updatedAt,
    ),
  };
}
