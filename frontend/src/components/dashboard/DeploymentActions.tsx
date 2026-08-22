import {
  ExternalLink,
  LoaderCircle,
  RotateCw,
  Square,
  Trash2,
} from "lucide-react";
import type { Deployment } from "@/types/deployment";

interface DeploymentActionsProps {
  deployment: Deployment;
  /** Canonical Publy URL (`/p/<slug>`). Prefer over Docker host ports. */
  publicUrl?: string | null;
  restarting: boolean;
  stopping: boolean;
  deleting: boolean;
  onStatus: () => void;
  onRestart: () => void;
  onStop: () => void;
  onDelete: () => void;
}

const actionClass =
  "inline-flex h-8 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-zinc-400 transition-colors hover:bg-white/[0.06] hover:text-zinc-100 disabled:pointer-events-none disabled:opacity-40";

export function DeploymentActions({
  deployment,
  publicUrl = null,
  restarting,
  stopping,
  deleting,
  onStatus,
  onRestart,
  onStop,
  onDelete,
}: DeploymentActionsProps) {
  const url =
    publicUrl ??
    (deployment.applicationName
      ? `/p/${deployment.applicationName}`
      : undefined);

  return (
    <div
      className="flex min-w-max items-center justify-end gap-0.5"
      onClick={(event) => event.stopPropagation()}
    >
      <a
        href={url}
        target="_blank"
        rel="noopener noreferrer"
        className={`${actionClass} ${!url ? "pointer-events-none opacity-40" : ""}`}
        aria-disabled={!url}
      >
        <ExternalLink className="h-3.5 w-3.5" />
        Open
      </a>
      <button className={actionClass} onClick={onStatus}>
        Status
      </button>
      <button
        className={actionClass}
        onClick={onRestart}
        disabled={restarting || deleting}
      >
        {restarting ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <RotateCw className="h-3.5 w-3.5" />
        )}
        Restart
      </button>
      <button
        className={actionClass}
        onClick={onStop}
        disabled={stopping || deleting || deployment.status === "STOPPED"}
      >
        {stopping ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Square className="h-3.5 w-3.5" />
        )}
        Stop
      </button>
      <button
        className={`${actionClass} hover:bg-red-500/10 hover:text-red-300`}
        onClick={onDelete}
        disabled={deleting}
      >
        {deleting ? (
          <LoaderCircle className="h-3.5 w-3.5 animate-spin" />
        ) : (
          <Trash2 className="h-3.5 w-3.5" />
        )}
        Delete
      </button>
    </div>
  );
}
