"use client";

import { useState } from "react";
import { formatBytes } from "@/api/accountApi";
import { getApiErrorMessage } from "@/api/deploymentApi";
import type { PublicPlan } from "@/api/plansApi";
import {
  useAccountUsage,
  useCreateUpgradeRequest,
  useUpgradeRequests,
} from "@/hooks/useAccountUsage";
import { useCurrentUser } from "@/hooks/useAuth";
import { usePublicPlans } from "@/hooks/usePlans";
import { Footer } from "@/components/landing/Footer";
import { Navbar } from "@/components/Navbar";
import { ComparisonTable } from "@/components/pricing/ComparisonTable";
import { PlanCard } from "@/components/pricing/PlanCard";
import { RequestAccessModal } from "@/components/pricing/RequestAccessModal";

export function PricingView() {
  const userQuery = useCurrentUser();
  const loggedIn = Boolean(userQuery.data);
  const plansQuery = usePublicPlans();
  const usageQuery = useAccountUsage({ enabled: loggedIn });
  const requestsQuery = useUpgradeRequests({ enabled: loggedIn });
  const requestUpgrade = useCreateUpgradeRequest();
  const [requestedPlan, setRequestedPlan] = useState<PublicPlan | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const plans = plansQuery.data ?? [];
  const usage = usageQuery.data;
  const currentKey = usage?.plan.key;
  const pending = requestsQuery.data?.pending ?? null;
  const latest = requestsQuery.data?.latest ?? null;

  function rank(plan: PublicPlan): number {
    return plan.limits.maxProjects;
  }

  const currentPlan = plans.find((plan) => plan.key === currentKey);

  return (
    <div className="relative min-h-screen">
      <Navbar />
      <main className="relative overflow-hidden px-6 pb-24 pt-36 md:pt-44">
        <div className="pointer-events-none absolute inset-0 bg-glow opacity-70" />
        <div className="pointer-events-none absolute inset-0 bg-grid opacity-40" />

        <div className="relative mx-auto max-w-6xl">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-sm font-medium uppercase tracking-[0.18em] text-zinc-500">
              Publy pricing
            </p>
            <h1 className="mt-4 text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
              Publish your software. Share one link.
            </h1>
            <p className="mt-4 text-lg leading-relaxed text-zinc-400">
              Upload your project, let Publy run it, and share it with anyone.
            </p>
          </div>

          {usage && (
            <div className="mx-auto mt-10 max-w-xl rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-4">
              <div className="text-xs uppercase tracking-wide text-zinc-500">
                Your plan
              </div>
              <div className="mt-1 text-lg font-semibold text-zinc-50">
                {usage.plan.displayName}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm text-zinc-300">
                <span>
                  Projects {usage.usage.projects} / {usage.limits.maxProjects}
                </span>
                <span>
                  Storage {formatBytes(usage.usage.storageBytes)} /{" "}
                  {formatBytes(usage.limits.maxTotalStorageBytes)}
                </span>
              </div>
              {pending ? (
                <p className="mt-3 text-sm text-amber-200">
                  Upgrade request pending for {pending.requestedPlan.displayName}.
                </p>
              ) : latest?.status === "REJECTED" ? (
                <p className="mt-3 text-sm text-zinc-400">
                  Upgrade request declined
                </p>
              ) : null}
            </div>
          )}

          {actionError ? (
            <p className="mt-6 text-center text-sm text-red-300">{actionError}</p>
          ) : null}

          {plansQuery.isError && (
            <p className="mt-10 text-center text-sm text-red-300">
              We couldn&apos;t load plans. Try again in a moment.
            </p>
          )}

          <div className="mt-12 grid gap-5 md:grid-cols-3">
            {plans.map((plan) => (
              <PlanCard
                key={plan.key}
                plan={plan}
                current={currentKey === plan.key}
                loggedIn={loggedIn}
                pending={Boolean(pending)}
                canUpgrade={
                  currentPlan ? rank(plan) > rank(currentPlan) : false
                }
                declined={latest?.status === "REJECTED"}
                requesting={
                  requestUpgrade.isPending &&
                  requestUpgrade.variables === plan.key
                }
                onRequestAccess={setRequestedPlan}
                onRequestUpgrade={(next) => {
                  setActionError(null);
                  requestUpgrade.mutate(next.key, {
                    onError: (error) =>
                      setActionError(getApiErrorMessage(error)),
                  });
                }}
              />
            ))}
          </div>

          {plans.length > 0 && <ComparisonTable plans={plans} />}
        </div>
      </main>
      <Footer />

      {requestedPlan && !loggedIn && (
        <RequestAccessModal
          planName={requestedPlan.displayName}
          onClose={() => setRequestedPlan(null)}
        />
      )}
    </div>
  );
}
