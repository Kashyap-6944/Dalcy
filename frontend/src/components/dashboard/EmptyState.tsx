import Link from "next/link";
import { Box } from "lucide-react";

export function EmptyState() {
  return (
    <div className="flex min-h-80 flex-col items-center justify-center rounded-xl border border-dashed border-white/[0.1] bg-white/[0.015] px-6 text-center">
      <div className="mb-4 flex h-11 w-11 items-center justify-center rounded-xl border border-white/[0.08] bg-white/[0.04]">
        <Box className="h-5 w-5 text-zinc-400" />
      </div>
      <h2 className="text-base font-semibold text-zinc-100">
        Publish your first app
      </h2>
      <p className="mt-2 max-w-sm text-sm text-zinc-500">
        Upload a ZIP. Publy builds it and gives you one link to share — like a
        Google Doc for software.
      </p>
      <Link
        href="/publish?welcome=1"
        className="mt-5 inline-flex h-10 items-center justify-center rounded-lg bg-white px-4 text-sm font-medium text-zinc-950 transition-colors hover:bg-zinc-100"
      >
        Publish an app
      </Link>
      <div className="mt-4 rounded-lg border border-white/[0.08] bg-black/30 px-4 py-2.5 font-mono text-sm text-zinc-300">
        <span className="mr-2 text-zinc-600">$</span>
        publy publish
      </div>
    </div>
  );
}
