"use client";

import { useEffect, useRef } from "react";
import { LoaderCircle, RotateCw, XCircle } from "lucide-react";
import { LogRow } from "@/components/dashboard/LogRow";
import { useDeploymentLogs } from "@/hooks/useDeploymentLogs";

export function DeploymentLogs({
  deploymentId,
}: {
  deploymentId: string;
}) {
  const logsQuery = useDeploymentLogs(deploymentId);
  const terminalRef = useRef<HTMLDivElement>(null);
  const logs = logsQuery.data ?? [];

  useEffect(() => {
    const terminal = terminalRef.current;
    if (terminal) {
      terminal.scrollTop = terminal.scrollHeight;
    }
  }, [logs.length]);

  return (
    <div className="overflow-hidden rounded-xl border border-white/[0.09] bg-[#050506] font-mono shadow-inner shadow-black">
      <div className="flex h-9 items-center justify-between border-b border-white/[0.07] bg-white/[0.025] px-3">
        <div className="flex gap-1.5">
          <span className="h-2 w-2 rounded-full bg-red-400/70" />
          <span className="h-2 w-2 rounded-full bg-amber-400/70" />
          <span className="h-2 w-2 rounded-full bg-emerald-400/70" />
        </div>
        <div className="flex items-center gap-2 text-[9px] text-zinc-600">
          {logsQuery.isFetching && !logsQuery.isPending && (
            <RotateCw className="h-2.5 w-2.5 animate-spin" />
          )}
          deployment output
        </div>
      </div>

      <div ref={terminalRef} className="h-[430px] overflow-y-auto">
        {logsQuery.isPending && (
          <div className="flex h-full items-center justify-center">
            <LoaderCircle className="h-5 w-5 animate-spin text-zinc-600" />
          </div>
        )}

        {logsQuery.isError && logs.length === 0 && (
          <div className="flex h-full flex-col items-center justify-center px-5 text-center">
            <XCircle className="mb-3 h-6 w-6 text-red-300" />
            <p className="text-xs text-zinc-300">Unable to load logs.</p>
            <button
              onClick={() => logsQuery.refetch()}
              className="mt-3 rounded border border-white/[0.1] px-3 py-1.5 text-[10px] text-zinc-300 transition-colors hover:bg-white/[0.05]"
            >
              Retry
            </button>
          </div>
        )}

        {logsQuery.isSuccess && logs.length === 0 && (
          <div className="flex h-full items-center justify-center text-xs text-zinc-600">
            No logs yet.
          </div>
        )}

        {logs.length > 0 && (
          <ol aria-label="Deployment logs">
            {logs.map((log) => (
              <LogRow key={log.id} log={log} />
            ))}
          </ol>
        )}
      </div>
    </div>
  );
}
