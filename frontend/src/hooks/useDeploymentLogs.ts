"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getDeploymentLogs } from "@/api/deploymentLogApi";

export const deploymentLogsKey = (deploymentId: string) =>
  ["deployments", deploymentId, "logs"] as const;

export function useDeploymentLogs(deploymentId: string) {
  return useQuery({
    queryKey: deploymentLogsKey(deploymentId),
    queryFn: () => getDeploymentLogs(deploymentId),
    enabled: Boolean(deploymentId),
    refetchInterval: 2_000,
    staleTime: 1_000,
    placeholderData: keepPreviousData,
  });
}
