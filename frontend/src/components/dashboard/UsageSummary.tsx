"use client";

import Link from "next/link";
import { formatBytes, type AccountUsage } from "@/api/accountApi";
import { useAccountUsage } from "@/hooks/useAccountUsage";

export function UsageSummary() {
  const usageQuery = useAccountUsage();
  const account = usageQuery.data;

  if (!account) {
    return null;
  }

  const projectRatio = ratio(account.usage.projects, account.limits.maxProjects);
  const storageRatio = ratio(
    account.usage.storageBytes,
    account.limits.maxTotalStorageBytes,
  );
  const atProjectLimit = account.usage.projects >= account.limits.maxProjects;
  const atStorageLimit =
    account.usage.storageBytes >= account.limits.maxTotalStorageBytes;

  return (
    <section className="mb-6 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs uppercase tracking-wide text-zinc-500">
            Current plan
          </div>
          <div className="mt-0.5 text-lg font-semibold text-zinc-50">
            {account.plan.displayName}
          </div>
        </div>
        <Link
          href="/pricing"
          className="text-sm text-zinc-400 underline-offset-4 hover:text-zinc-200 hover:underline"
        >
          View plans
        </Link>
      </div>

      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <UsageMeter
          label="Projects"
          value={`${account.usage.projects} / ${account.limits.maxProjects}`}
          ratio={projectRatio}
        />
        <UsageMeter
          label="Storage"
          value={`${formatBytes(account.usage.storageBytes)} / ${formatBytes(account.limits.maxTotalStorageBytes)}`}
          ratio={storageRatio}
        />
        <div>
          <div className="text-xs text-zinc-500">Maximum upload</div>
          <div className="mt-1 font-mono text-sm text-zinc-100">
            {formatBytes(account.limits.maxUploadBytes)}
          </div>
        </div>
      </div>

      {limitMessage(account, atProjectLimit, atStorageLimit) && (
        <p className="mt-4 text-sm text-zinc-300">
          {limitMessage(account, atProjectLimit, atStorageLimit)}{" "}
          <Link href="/pricing" className="text-zinc-100 underline underline-offset-4">
            View plans
          </Link>
        </p>
      )}
    </section>
  );
}

function UsageMeter({
  label,
  value,
  ratio: filled,
}: {
  label: string;
  value: string;
  ratio: number;
}) {
  const width = Math.min(100, Math.round(filled * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-zinc-500">{label}</span>
        <span className="font-mono text-sm text-zinc-100">{value}</span>
      </div>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.08]"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={width}
        aria-label={label}
      >
        <div
          className="h-full rounded-full bg-zinc-200"
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

function ratio(used: number, max: number): number {
  if (max <= 0) {
    return 0;
  }
  return Math.min(1, used / max);
}

function limitMessage(
  account: AccountUsage,
  atProjectLimit: boolean,
  atStorageLimit: boolean,
): string | null {
  if (atProjectLimit) {
    return `You've reached the project limit for your ${account.plan.displayName} plan.`;
  }
  if (atStorageLimit) {
    return `You've reached the storage limit for your ${account.plan.displayName} plan.`;
  }
  return null;
}
