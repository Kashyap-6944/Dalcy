import { Box } from "lucide-react";

export function EmptyState() {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-white/[0.015] px-6 text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04]">
        <Box className="h-5 w-5 text-zinc-400" />
      </div>
      <h2 className="text-base font-semibold text-zinc-100">
        No deployments yet
      </h2>
      <p className="mt-2 text-sm text-zinc-500">
        Publish your first application from the command line.
      </p>
      <div className="mt-5 rounded-lg border border-white/[0.08] bg-black/30 px-4 py-2.5 font-mono text-sm text-zinc-300">
        <span className="mr-2 text-zinc-600">$</span>
        publy publish
      </div>
    </div>
  );
}
