"use client";

import { useEffect, useState } from "react";
import { ChevronLeft, ExternalLink, LoaderCircle, X } from "lucide-react";
import { getApiErrorMessage } from "@/api/deploymentApi";
import { ActivityTimeline } from "@/components/dashboard/ActivityTimeline";
import { DeploymentLogs } from "@/components/dashboard/DeploymentLogs";
import { DeploymentStatusBadge } from "@/components/dashboard/DeploymentStatusBadge";
import { useDeployment } from "@/hooks/useDeployment";

interface DeploymentDetailsDrawerProps {
  deploymentId: string | null;
  onClose: () => void;
  /** When set, shows a back control returning to the project history. */
  onBack?: () => void;
}

const TABS = ["overview", "activity", "logs", "runtime"] as const;
type DrawerTab = (typeof TABS)[number];

function displayValue(value: string | number | null | undefined) {
  return value === null || value === undefined || value === "" ? "—" : value;
}

function formatDate(value: string | null | undefined) {
  if (!value) return "—";
  return new Intl.DateTimeFormat(undefined, {
    dateStyle: "medium",
    timeStyle: "long",
  }).format(new Date(value));
}

export function DeploymentDetailsDrawer({
  deploymentId,
  onClose,
  onBack,
}: DeploymentDetailsDrawerProps) {
  const [activeTab, setActiveTab] = useState<DrawerTab>("overview");
  const deploymentQuery = useDeployment(deploymentId);

  useEffect(() => {
    if (!deploymentId) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", closeOnEscape);
    return () => window.removeEventListener("keydown", closeOnEscape);
  }, [deploymentId, onClose]);

  if (!deploymentId) return null;

  const deployment = deploymentQuery.data?.deployment;
  const runtime = deploymentQuery.data?.runtime ?? null;
  const rows = deployment
    ? [
        ["Deployment ID", deployment.deploymentId],
        ["Framework", deployment.framework],
        ["Runtime", deployment.runtime],
        ["Image Name", deployment.imageName],
        ["Container Name", deployment.containerName],
        ["Container ID", deployment.containerId],
        ["Host Port", deployment.hostPort],
        ["Started At", formatDate(deployment.startedAt)],
        ["Completed At", formatDate(deployment.completedAt)],
      ]
    : [];
  const runtimeRows = runtime
    ? [
        ["Base Image", runtime.baseImage],
        ["Install Command", runtime.installCommand],
        ["Build Command", runtime.buildCommand],
        ["Start Command", runtime.startCommand],
        ["Exposed Port", runtime.exposedPort],
        ["Health Check", runtime.healthCheck],
      ]
    : [];
  const url = deployment?.applicationName
    ? `/p/${deployment.applicationName}`
    : null;

  return (
    <div className="fixed inset-0 z-50">
      <button
        className="absolute inset-0 bg-black/65 backdrop-blur-[2px]"
        onClick={onClose}
        aria-label="Close deployment details"
      />
      <aside
        className="absolute inset-y-0 right-0 w-full max-w-lg overflow-y-auto border-l border-white/[0.1] bg-[#0b0b0d] p-6 shadow-2xl shadow-black"
        aria-label="Deployment details"
      >
        <div className="flex items-start justify-between">
          <div>
            {onBack && (
              <button
                onClick={onBack}
                className="mb-3 inline-flex items-center gap-1 text-xs font-medium text-zinc-500 transition-colors hover:text-zinc-200"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Deployment history
              </button>
            )}
            <p className="text-xs font-medium uppercase tracking-wider text-zinc-600">
              {deployment?.deploymentNumber
                ? `Deployment #${deployment.deploymentNumber}`
                : "Deployment details"}
            </p>
            <h2 className="mt-2 text-xl font-semibold text-zinc-100">
              {deployment?.applicationName ??
                deployment?.imageName ??
                "Deployment"}
            </h2>
            <p className="mt-1 font-mono text-xs text-zinc-600">
              {deploymentId}
            </p>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-zinc-500 transition-colors hover:bg-white/[0.06] hover:text-zinc-100"
            aria-label="Close"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="mt-6 flex border-b border-white/[0.08]">
          {TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveTab(tab)}
              className={`relative px-4 pb-3 text-sm font-medium capitalize transition-colors ${
                activeTab === tab
                  ? "text-zinc-100 after:absolute after:inset-x-0 after:-bottom-px after:h-px after:bg-blue-400"
                  : "text-zinc-500 hover:text-zinc-300"
              }`}
            >
              {tab}
            </button>
          ))}
        </div>

        {activeTab === "overview" && deploymentQuery.isPending && (
          <div className="flex h-64 items-center justify-center">
            <LoaderCircle className="h-5 w-5 animate-spin text-zinc-500" />
          </div>
        )}

        {activeTab === "overview" && deploymentQuery.isError && (
          <div className="mt-8 rounded-lg border border-red-400/15 bg-red-400/[0.06] p-4 text-sm text-red-300">
            {getApiErrorMessage(deploymentQuery.error)}
          </div>
        )}

        {activeTab === "overview" && deployment && (
          <>
            <div className="mt-6">
              <DeploymentStatusBadge status={deployment.status} />
            </div>
            <dl className="mt-6 divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02] px-4">
              {rows.map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[130px_1fr] gap-4 py-3.5"
                >
                  <dt className="text-xs text-zinc-600">{label}</dt>
                  <dd className="break-all font-mono text-xs text-zinc-300">
                    {displayValue(value)}
                  </dd>
                </div>
              ))}
            </dl>
            <div className="mt-6">
              <p className="mb-2 text-xs text-zinc-600">Public URL</p>
              <p className="mb-2 text-[11px] text-zinc-600">
                Served through Publy — Docker ports stay internal.
              </p>
              {url ? (
                <a
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between rounded-lg border border-white/[0.08] bg-white/[0.03] px-4 py-3 font-mono text-xs text-[#5b8def] transition-colors hover:border-[#5b8def]/30 hover:bg-[#5b8def]/5"
                >
                  {url}
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
              ) : (
                <p className="text-sm text-zinc-600">Not available</p>
              )}
            </div>
          </>
        )}

        {activeTab === "activity" && (
          <div className="mt-6">
            <ActivityTimeline deploymentId={deploymentId} />
          </div>
        )}

        {activeTab === "logs" && (
          <div className="mt-6">
            <DeploymentLogs deploymentId={deploymentId} />
          </div>
        )}

        {activeTab === "runtime" && (
          <div className="mt-6">
            {runtime ? (
              <>
                <dl className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-white/[0.02] px-4">
                  {runtimeRows.map(([label, value]) => (
                    <div
                      key={label}
                      className="grid grid-cols-[130px_1fr] gap-4 py-3.5"
                    >
                      <dt className="text-xs text-zinc-600">{label}</dt>
                      <dd className="break-all font-mono text-xs text-zinc-300">
                        {displayValue(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
                <p className="mb-2 mt-6 text-xs text-zinc-600">
                  Environment variables
                </p>
                {Object.keys(runtime.environment).length > 0 ? (
                  <div className="divide-y divide-white/[0.06] rounded-xl border border-white/[0.08] bg-black/30 px-4">
                    {Object.entries(runtime.environment).map(([key, value]) => (
                      <div key={key} className="py-3 font-mono text-xs">
                        <span className="text-emerald-300">{key}</span>
                        <span className="text-zinc-600">=</span>
                        <span className="break-all text-zinc-300">{value}</span>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-sm text-zinc-600">
                    No environment variables.
                  </p>
                )}
              </>
            ) : (
              <p className="text-sm text-zinc-500">
                Runtime configuration is only available for deployments made
                since the backend last started.
              </p>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
