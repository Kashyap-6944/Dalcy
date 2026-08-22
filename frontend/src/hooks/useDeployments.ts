"use client";

import {
  useMutation,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  deleteDeployment,
  restartDeployment,
  stopDeployment,
} from "@/api/deploymentApi";
import { deploymentActivityKey } from "@/hooks/useDeploymentActivity";
import { deploymentLogsKey } from "@/hooks/useDeploymentLogs";
import { projectKeys } from "@/hooks/useProjects";
import type {
  Deployment,
  DeploymentDetail,
  DeploymentStatus,
} from "@/types/deployment";
import type { ProjectDeploymentsResponse } from "@/types/project";

export const deploymentKeys = {
  detail: (deploymentId: string) => ["deployments", deploymentId] as const,
};

/** Matches every cached project deployment-history query. */
const historyFilter = {
  predicate: (query: { queryKey: readonly unknown[] }) =>
    query.queryKey[0] === "projects" &&
    query.queryKey.length === 3 &&
    query.queryKey[2] === "deployments",
};

function patchHistoryCaches(
  queryClient: QueryClient,
  patch: (deployments: Deployment[]) => Deployment[],
) {
  queryClient.setQueriesData<ProjectDeploymentsResponse>(
    historyFilter,
    (current) =>
      current ? { ...current, deployments: patch(current.deployments) } : current,
  );
}

function optimisticallySetStatus(
  queryClient: QueryClient,
  deploymentId: string,
  status: DeploymentStatus,
) {
  patchHistoryCaches(queryClient, (deployments) =>
    deployments.map((deployment) =>
      deployment.deploymentId === deploymentId
        ? { ...deployment, status }
        : deployment,
    ),
  );
}

function useLifecycleMutation(
  mutationFn: (deploymentId: string) => Promise<Deployment>,
  optimisticStatus: DeploymentStatus,
) {
  const queryClient = useQueryClient();

  return useMutation<Deployment, Error, string>({
    mutationFn,
    onMutate: async (deploymentId) => {
      await queryClient.cancelQueries({ queryKey: projectKeys.all });
      optimisticallySetStatus(queryClient, deploymentId, optimisticStatus);
    },
    onSuccess: (deployment) => {
      patchHistoryCaches(queryClient, (deployments) =>
        deployments.map((item) =>
          item.deploymentId === deployment.deploymentId ? deployment : item,
        ),
      );
      queryClient.setQueryData<DeploymentDetail>(
        deploymentKeys.detail(deployment.deploymentId),
        (current) =>
          current
            ? { ...current, deployment }
            : { deployment, runtime: null },
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}

export function useStopDeployment() {
  return useLifecycleMutation(stopDeployment, "STOPPED");
}

export function useRestartDeployment() {
  return useLifecycleMutation(restartDeployment, "BUILDING");
}

export function useDeleteDeployment() {
  const queryClient = useQueryClient();

  return useMutation<unknown, Error, string>({
    mutationFn: deleteDeployment,
    onMutate: async (deploymentId) => {
      await queryClient.cancelQueries({ queryKey: projectKeys.all });
      patchHistoryCaches(queryClient, (deployments) =>
        deployments.filter(
          (deployment) => deployment.deploymentId !== deploymentId,
        ),
      );
    },
    onSuccess: (_data, deploymentId) => {
      queryClient.removeQueries({
        queryKey: deploymentKeys.detail(deploymentId),
      });
      queryClient.removeQueries({
        queryKey: deploymentActivityKey(deploymentId),
      });
      queryClient.removeQueries({
        queryKey: deploymentLogsKey(deploymentId),
      });
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: projectKeys.all }),
  });
}
