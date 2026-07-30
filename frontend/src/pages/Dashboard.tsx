"use client";

import { useState } from "react";
import { AlertCircle, RefreshCw } from "lucide-react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { DeploymentDetailsDrawer } from "@/components/dashboard/DeploymentDetailsDrawer";
import { DeploymentTable } from "@/components/dashboard/DeploymentTable";
import { EmptyState } from "@/components/dashboard/EmptyState";
import { LoadingState } from "@/components/dashboard/LoadingState";
import {
  useDeleteDeployment,
  useDeployments,
  useRestartDeployment,
  useStopDeployment,
} from "@/hooks/useDeployments";

export default function Dashboard() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const deploymentsQuery = useDeployments();
  const stopMutation = useStopDeployment();
  const restartMutation = useRestartDeployment();
  const deleteMutation = useDeleteDeployment();

  const deployments = deploymentsQuery.data ?? [];
  const runningCount = deployments.filter(
    (deployment) => deployment.status === "RUNNING",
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
    if (selectedId === deploymentId) setSelectedId(null);
    deleteMutation.mutate(deploymentId, {
      onError: (error) => setActionError(getApiErrorMessage(error)),
    });
  }

  return (
    <div className="relative min-h-screen overflow-hidden">
      <div className="pointer-events-none absolute inset-0 bg-grid opacity-35" />
      <div className="pointer-events-none absolute inset-0 bg-glow opacity-60" />

      <main className="relative z-10 mx-auto max-w-[1440px] px-5 py-8 sm:px-8 lg:px-12">
        <header className="mb-8 flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
          <div>
            <div className="mb-3 flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-gradient-to-br from-[#5b8def] to-[#3d6fd4] text-sm font-bold text-white">
                P
              </div>
              <span className="text-sm font-semibold text-zinc-300">Publy</span>
            </div>
            <h1 className="text-2xl font-semibold tracking-tight text-zinc-50 sm:text-3xl">
              Publy Dashboard
            </h1>
            <p className="mt-2 text-sm text-zinc-500">
              Running Deployments
              <span className="ml-2 rounded-full bg-emerald-400/10 px-2 py-0.5 font-mono text-xs text-emerald-300">
                {runningCount}
              </span>
            </p>
          </div>
          <button
            onClick={() => deploymentsQuery.refetch()}
            disabled={deploymentsQuery.isFetching}
            className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-lg border border-white/[0.1] bg-white/[0.04] px-4 text-sm font-medium text-zinc-300 transition-colors hover:border-white/[0.16] hover:bg-white/[0.07] disabled:opacity-50 sm:self-auto"
          >
            <RefreshCw
              className={`h-4 w-4 ${
                deploymentsQuery.isFetching ? "animate-spin" : ""
              }`}
            />
            Refresh
          </button>
        </header>

        {actionError && (
          <div className="mb-5 flex items-center gap-2 rounded-lg border border-red-400/15 bg-red-400/[0.06] px-4 py-3 text-sm text-red-300">
            <AlertCircle className="h-4 w-4 shrink-0" />
            {actionError}
          </div>
        )}

        {deploymentsQuery.isPending && <LoadingState />}

        {deploymentsQuery.isError && (
          <div className="flex min-h-72 flex-col items-center justify-center rounded-xl border border-red-400/10 bg-red-400/[0.03] px-6 text-center">
            <AlertCircle className="mb-4 h-7 w-7 text-red-300" />
            <h2 className="font-semibold text-zinc-100">
              We couldn&apos;t load your deployments
            </h2>
            <p className="mt-2 max-w-md text-sm text-zinc-500">
              {getApiErrorMessage(deploymentsQuery.error)}
            </p>
            <button
              onClick={() => deploymentsQuery.refetch()}
              className="mt-5 rounded-lg bg-white px-4 py-2 text-sm font-medium text-zinc-950 hover:bg-zinc-100"
            >
              Retry
            </button>
          </div>
        )}

        {deploymentsQuery.isSuccess &&
          (deployments.length === 0 ? (
            <EmptyState />
          ) : (
            <DeploymentTable
              deployments={deployments}
              restartingId={
                restartMutation.isPending
                  ? restartMutation.variables
                  : undefined
              }
              stoppingId={
                stopMutation.isPending ? stopMutation.variables : undefined
              }
              deletingId={
                deleteMutation.isPending ? deleteMutation.variables : undefined
              }
              onSelect={setSelectedId}
              onRestart={restart}
              onStop={stop}
              onDelete={remove}
            />
          ))}
      </main>

      <DeploymentDetailsDrawer
        key={selectedId ?? "closed"}
        deploymentId={selectedId}
        onClose={() => setSelectedId(null)}
      />
    </div>
  );
}
