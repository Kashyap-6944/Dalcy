"use client";

import { useEffect } from "react";
import { AlertCircle, ChevronRight, LoaderCircle, X } from "lucide-react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { DeploymentActions } from "@/components/dashboard/DeploymentActions";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { ProjectMetadataEditor } from "@/components/dashboard/ProjectMetadataEditor";
import { ShareLinkPanel } from "@/components/share/ShareLinkPanel";
import { useProjectDeployments } from "@/hooks/useProjects";
import type { Deployment } from "@/types/deployment";

interface DeploymentHistoryDrawerProps {
  projectId: string | null;
  restartingId?: string;
  stoppingId?: string;
  deletingId?: string;
  onClose: () => void;
  onSelectDeployment: (deploymentId: string) => void;
  onRestart: (deploymentId: string) => void;
  onStop: (deploymentId: string) => void;
  onDelete: (deploymentId: string) => void;
}

function formatDate(value: string | null) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

export function DeploymentHistoryDrawer({
  projectId,
  restartingId,
  stoppingId,
  deletingId,
  onClose,
  onSelectDeployment,
  onRestart,
  onStop,
  onDelete,
}: DeploymentHistoryDrawerProps) {
  const historyQuery = useProjectDeployments(projectId);

  useEffect(() => {
    if (!projectId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [projectId, onClose]);

  if (!projectId) return null;

  const project = historyQuery.data?.project;
  const deployments = historyQuery.data?.deployments ?? [];

  return (
    <div className="fixed inset-0 z-50">
      <button
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Close deployment history"
      />
      <aside
        className="absolute inset-y-0 right-0 w-full max-w-xl overflow-y-auto border-l border-white/[0.1] bg-[#0b0b0d] p-6 shadow-2xl shadow-black"
        aria-label="Deployment history"
      >
        <div className="flex items-start justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
              Project
            </p>
            <h2 className="mt-2 text-xl font-semibold text-zinc-100">
              {project?.displayTitle ?? project?.name ?? "…"}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              {project
                ? `${project.deploymentCount} deployment${
                    project.deploymentCount === 1 ? "" : "s"
                  }`
                : ""}
            </p>
            {project?.displayDescription &&
              project.displayDescription !== "No description provided." && (
                <p className="mt-2 max-w-sm text-sm text-zinc-400">
                  {project.displayDescription}
                </p>
              )}
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {project?.shareSlug && (
          <div className="mt-6 space-y-4">
            <ShareLinkPanel
              shareSlug={project.shareSlug}
              shareUrl={project.shareUrl}
            />
            <ProjectMetadataEditor project={project} />
          </div>
        )}

        <h3 className="mt-8 text-xs font-medium uppercase tracking-wider text-zinc-600">
          Deployment history
        </h3>

        {historyQuery.isPending && (
          <div className="flex h-48 items-center justify-center">
            <LoaderCircle className="h-5 w-5 animate-spin text-zinc-500" />
          </div>
        )}

        {historyQuery.isError && deployments.length === 0 && (
          <div className="mt-4 flex items-center gap-2 rounded-lg border border-red-400/15 bg-red-400/[0.06] px-4 py-3 text-sm text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {getApiErrorMessage(historyQuery.error)}
          </div>
        )}

        {historyQuery.isSuccess && deployments.length === 0 && (
          <p className="mt-4 text-sm text-zinc-500">
            No deployments yet for this project.
          </p>
        )}

        <ul className="mt-3 space-y-2">
          {deployments.map((deployment: Deployment) => (
            <li key={deployment.deploymentId}>
              <div
                role="button"
                tabIndex={0}
                onClick={() => onSelectDeployment(deployment.deploymentId)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    onSelectDeployment(deployment.deploymentId);
                  }
                }}
                className="group cursor-pointer rounded-xl border border-white/[0.08] bg-white/[0.02] p-4 transition-colors hover:border-white/[0.16] hover:bg-white/[0.04]"
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-sm font-semibold text-zinc-200">
                      {deployment.deploymentNumber
                        ? `Deployment #${deployment.deploymentNumber}`
                        : "Deployment"}
                    </span>
                    <DeploymentStatusBadge status={deployment.status} />
                    {project?.latestSuccessfulDeploymentId ===
                      deployment.deploymentId && (
                      <span className="rounded-full border border-[#5b8def]/25 bg-[#5b8def]/10 px-2 py-0.5 text-[10px] font-medium uppercase tracking-wide text-[#5b8def]">
                        Live share
                      </span>
                    )}
                  </div>
                  <ChevronRight className="h-4 w-4 text-zinc-600 transition-transform group-hover:translate-x-0.5 group-hover:text-zinc-400" />
                </div>
                <p className="mt-2 font-mono text-[11px] text-zinc-600">
                  {deployment.deploymentId}
                </p>
                <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-zinc-500">
                    {deployment.startedAt
                      ? `Started ${formatDate(deployment.startedAt)}`
                      : `Updated ${formatDate(deployment.updatedAt)}`}
                  </span>
                  <DeploymentActions
                    deployment={deployment}
                    publicUrl={
                      project
                        ? `/p/${project.shareSlug}`
                        : null
                    }
                    restarting={restartingId === deployment.deploymentId}
                    stopping={stoppingId === deployment.deploymentId}
                    deleting={deletingId === deployment.deploymentId}
                    onStatus={() => onSelectDeployment(deployment.deploymentId)}
                    onRestart={() => onRestart(deployment.deploymentId)}
                    onStop={() => onStop(deployment.deploymentId)}
                    onDelete={() => onDelete(deployment.deploymentId)}
                  />
                </div>
              </div>
            </li>
          ))}
        </ul>
      </aside>
    </div>
  );
}
