"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, RefreshCw } from "lucide-react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { DeploymentDetailsDrawer } from "@/components/dashboard/DeploymentDetailsDrawer";
import { DeploymentHistoryDrawer } from "@/components/dashboard/DeploymentHistoryDrawer";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { LoadingState } from "@/components/dashboard/LoadingState";
import { ProjectList } from "@/components/dashboard/ProjectList";
import { UsageSummary } from "@/components/dashboard/UsageSummary";
import { UserMenu } from "@/components/dashboard/UserMenu";
import {
  useDeleteDeployment,
  useRestartDeployment,
  useStopDeployment,
} from "@/hooks/useDeployments";
import { useProjects } from "@/hooks/useProjects";

export default function Dashboard() {
  const [selectedProjectId, setSelectedProjectId] = useState<string | null>(
    null,
  );
  const [selectedDeploymentId, setSelectedDeploymentId] = useState<
    string | null
  >(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const projectsQuery = useProjects();
  const stopMutation = useStopDeployment();
  const restartMutation = useRestartDeployment();
  const deleteMutation = useDeleteDeployment();

  const projects = projectsQuery.data ?? [];
  const runningCount = projects.filter(
    (project) => project.latestStatus === "RUNNING",
  ).length;

  function stop(deploymentId: string) {
    if (!window.confirm("Stop this deployment? Its application will go offline.")) {
      return;
    }
    setActionError(null);
    stopMutation.mutate(deploymentId, {
      onError: (error) => setActionError(getApiErrorMessage(error)),
    });
  }

  function restart(deploymentId: string) {
    setActionError(null);
    restartMutation.mutate(deploymentId, {
      onError: (error) => setActionError(getApiErrorMessage(error)),
    });
  }

  function remove(deploymentId: string) {
    if (
      !window.confirm(
        "Delete this deployment? This removes its container and cannot be undone.",
      )
    ) {
      return;
    }
    setActionError(null);
    if (selectedDeploymentId === deploymentId) setSelectedDeploymentId(null);
    deleteMutation.mutate(deploymentId, {
      onError: (error) => setActionError(getApiErrorMessage(error)),
    });
  }

  function closeDrawers() {
    setSelectedDeploymentId(null);
    setSelectedProjectId(null);
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-35" />
      <div className="pointer-events-none absolute inset-0 bg-glow opacity-60" />

      <main className="relative z-10 mx-auto max-w-[1440px] px-5 py-8 sm:px-8 lg:px-12">
        <header className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <Link href="/" className="mb-3 flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4] text-sm font-bold text-white">
                P
              </div>
              <span className="text-sm font-semibold text-zinc-300">Publy</span>
            </Link>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
              Publy Dashboard
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              Projects
              <span className="ml-2 rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-xs text-zinc-300">
                {projects.length}
              </span>
              <span className="ml-4">Running</span>
              <span className="ml-2 rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-xs text-emerald-300">
                {runningCount}
              </span>
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-3 self-start sm:self-auto">
            <Link
              href="/pricing"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-white/[0.1] px-4 text-sm font-medium text-zinc-300 hover:bg-white/[0.05]"
            >
              Plans
            </Link>
            <Link
              href="/publish"
              className="inline-flex h-10 items-center justify-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-100"
            >
              Publish
            </Link>
            <UserMenu />
            <button
              onClick={() => projectsQuery.refetch()}
              disabled={projectsQuery.isFetching}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${
                  projectsQuery.isFetching ? "animate-spin" : ""
                }`}
              />
              Refresh
            </button>
          </div>
        </header>

        <UsageSummary />

        {actionError && (
          <div className="mb-5 flex items-center gap-2 rounded-lg border border-red-400/15 bg-red-400/[0.06] px-4 py-3 text-sm text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {actionError}
          </div>
        )}

        {projectsQuery.isPending && <LoadingState />}

        {projectsQuery.isError && (
          <div className="flex min-h-72 flex-col items-center justify-center rounded-xl border border-red-400/10 bg-red-400/[0.03] px-6 text-center">
            <AlertCircle className="mb-4 h-7 w-7 text-red-300" />
            <h2 className="font-semibold text-zinc-100">
              We couldn&apos;t load your projects
            </h2>
            <p className="mt-2 max-w-md text-sm text-zinc-500">
              {getApiErrorMessage(projectsQuery.error)}
            </p>
            <button
              onClick={() => projectsQuery.refetch()}
              className="mt-5 rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-100"
            >
              Retry
            </button>
          </div>
        )}

        {projectsQuery.isSuccess &&
          (projects.length === 0 ? (
            <EmptyState />
          ) : (
            <ProjectList
              projects={projects}
              onOpenProject={setSelectedProjectId}
            />
          ))}
      </main>

      {selectedDeploymentId ? (
        <DeploymentDetailsDrawer
          key={selectedDeploymentId}
          deploymentId={selectedDeploymentId}
          onClose={closeDrawers}
          onBack={
            selectedProjectId
              ? () => setSelectedDeploymentId(null)
              : undefined
          }
        />
      ) : (
        <DeploymentHistoryDrawer
          key={selectedProjectId ?? "closed"}
          projectId={selectedProjectId}
          restartingId={
            restartMutation.isPending ? restartMutation.variables : undefined
          }
          stoppingId={
            stopMutation.isPending ? stopMutation.variables : undefined
          }
          deletingId={
            deleteMutation.isPending ? deleteMutation.variables : undefined
          }
          onClose={closeDrawers}
          onSelectDeployment={setSelectedDeploymentId}
          onRestart={restart}
          onStop={stop}
          onDelete={remove}
        />
      )}
    </div>
  );
}
