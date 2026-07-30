"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { getDeployment } from "@/api/deploymentApi";
import { deploymentKeys } from "@/hooks/useDeployments";
import type { Deployment } from "@/types/deployment";

export function useDeployment(deploymentId: string | null) {
  const queryClient = useQueryClient();

  return useQuery({
    queryKey: deploymentKeys.detail(deploymentId ?? ""),
    queryFn: () => getDeployment(deploymentId!),
    enabled: Boolean(deploymentId),
    initialData: () =>
      queryClient
        .getQueryData<Deployment[]>(deploymentKeys.all)
        ?.find((deployment) => deployment.deploymentId === deploymentId),
    initialDataUpdatedAt: () =>
      queryClient.getQueryState(deploymentKeys.all)?.dataUpdatedAt,
  });
}
