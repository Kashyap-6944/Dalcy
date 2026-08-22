"use client";

import { useQuery } from "@tanstack/react-query";
import { getDeploymentDetail } from "@/api/deploymentApi";
import { deploymentKeys } from "@/hooks/useDeployments";
import type { DeploymentStatus } from "@/types/deployment";

const ACTIVE_STATUSES: DeploymentStatus[] = [
  "UPLOADED",
  "ANALYZED",
  "PLANNED",
  "BUILDING",
];

export function useDeployment(
  deploymentId: string | null,
  options?: { pollWhileActive?: boolean },
) {
  const pollWhileActive = options?.pollWhileActive ?? false;

  return useQuery({
    queryKey: deploymentKeys.detail(deploymentId ?? ""),
    queryFn: () => getDeploymentDetail(deploymentId!),
    enabled: Boolean(deploymentId),
    refetchInterval: (query) => {
      if (!pollWhileActive) return false;
      const status = query.state.data?.deployment.status;
      if (!status || ACTIVE_STATUSES.includes(status)) return 2_000;
      return false;
    },
  });
}
