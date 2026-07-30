"use client";

import { useQuery } from "@tanstack/react-query";
import { getDeploymentActivity } from "@/api/activityApi";

export const deploymentActivityKey = (deploymentId: string) =>
  ["deployments", deploymentId, "activity"] as const;

export function useDeploymentActivity(deploymentId: string) {
  return useQuery({
    queryKey: deploymentActivityKey(deploymentId),
    queryFn: () => getDeploymentActivity(deploymentId),
    enabled: Boolean(deploymentId),
    refetchInterval: 2_000,
    staleTime: 1_000,
  });
}
