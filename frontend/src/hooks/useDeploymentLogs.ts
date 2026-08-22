"use client";

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { getDeploymentLogs } from "@/api/deploymentLogApi";

export const deploymentLogsKey = (deploymentId: string) =>
  ["deployments", deploymentId, "logs"] as const;

export function useDeploymentLogs(
  deploymentId: string,
  options?: {
    /** Poll interval in ms. Pass `false` to freeze (e.g. after publish completes). */
    refetchInterval?: number | false;
  },
) {
  const refetchInterval = options?.refetchInterval ?? 2_000;

  return useQuery({
    queryKey: deploymentLogsKey(deploymentId),
    queryFn: () => getDeploymentLogs(deploymentId),
    enabled: Boolean(deploymentId),
    refetchInterval,
    staleTime: refetchInterval === false ? Infinity : 500,
    placeholderData: keepPreviousData,
  });
}
