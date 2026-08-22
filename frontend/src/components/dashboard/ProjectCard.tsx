import { Clock, Layers, Link2 } from "lucide-react";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { resolveShareUrl } from "@/lib/share-url";
import type { Project } from "@/types/project";

interface ProjectCardProps {
  project: Project;
  onOpen: () => void;
}

function formatRelativeTime(value: string) {
  const elapsedMs = Date.now() - new Date(value).getTime();
  const minutes = Math.round(elapsedMs / 60_000);

  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;

  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours}h ago`;

  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(
    new Date(value),
  );
}

export function ProjectCard({ project, onOpen }: ProjectCardProps) {
  const shareUrl = resolveShareUrl(
    project.shareSlug,
    project.publicUrl ?? project.shareUrl,
  );

  return (
    <button
      onClick={onOpen}
      className="group flex w-full flex-col rounded-xl border border-white/[0.08] bg-white/[0.02] p-5 text-left transition-colors hover:border-white/[0.16] hover:bg-white/[0.04]"
    >
      <div className="flex w-full items-start justify-between gap-3">
        <h3 className="truncate text-base font-semibold text-zinc-100">
          {project.displayTitle || project.name}
        </h3>
        {project.latestStatus ? (
          <DeploymentStatusBadge status={project.latestStatus} />
        ) : (
          <span className="rounded-full border border-white/[0.08] px-2 py-0.5 text-[11px] text-zinc-500">
            NO DEPLOYMENTS
          </span>
        )}
      </div>

      {shareUrl && (
        <div className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
          <Link2 className="h-3.5 w-3.5 shrink-0 text-zinc-600" />
          <span className="truncate font-mono text-[#5b8def]/90">{shareUrl}</span>
        </div>
      )}

      <div className="mt-4 flex items-center gap-2 text-sm text-zinc-400">
        <Layers className="h-4 w-4 text-zinc-600" />
        {project.latestDeploymentNumber ? (
          <>
            <span className="font-mono text-zinc-300">
              Deployment #{project.latestDeploymentNumber}
            </span>
            <span className="text-zinc-600">·</span>
            <span className="text-xs text-zinc-500">
              {project.deploymentCount} total
            </span>
          </>
        ) : (
          <span className="text-xs text-zinc-500">Not deployed yet</span>
        )}
      </div>

      <div className="mt-3 flex items-center gap-2 text-xs text-zinc-500">
        <Clock className="h-3.5 w-3.5 text-zinc-600" />
        Updated {formatRelativeTime(project.updatedAt)}
      </div>
    </button>
  );
}
