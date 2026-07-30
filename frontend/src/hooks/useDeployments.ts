"use client";

import {
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import {
  deleteDeployment,
  getDeployments,
  restartDeployment,
  stopDeployment,
} from "@/api/deploymentApi";
import { deploymentActivityKey } from "@/hooks/useDeploymentActivity";
import { deploymentLogsKey } from "@/hooks/useDeploymentLogs";
import type { Deployment, DeploymentStatus } from "@/types/deployment";

export const deploymentKeys = {
  all: ["deployments"] as const,
  detail: (deploymentId: string) =>
    ["deployments", deploymentId] as const,
};

export function useDeployments() {
  return useQuery({
    queryKey: deploymentKeys.all,
    queryFn: getDeployments,
    refetchInterval: 5_000,
    staleTime: 4_000,
  });
}

type MutationContext = { previous?: Deployment[] };

function optimisticallySetStatus(
  queryClient: QueryClient,
  deploymentId: string,
  status: DeploymentStatus,
) {
  queryClient.setQueryData<Deployment[]>(deploymentKeys.all, (current) =>
    current?.map((deployment) =>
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

  return useMutation<Deployment, Error, string, MutationContext>({
    mutationFn,
    onMutate: async (deploymentId) => {
      await queryClient.cancelQueries({ queryKey: deploymentKeys.all });
      const previous = queryClient.getQueryData<Deployment[]>(
        deploymentKeys.all,
      );
      optimisticallySetStatus(queryClient, deploymentId, optimisticStatus);
      return { previous };
    },
    onError: (_error, _deploymentId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(deploymentKeys.all, context.previous);
      }
    },
    onSuccess: (deployment) => {
      queryClient.setQueryData<Deployment[]>(deploymentKeys.all, (current) =>
        current?.map((item) =>
          item.deploymentId === deployment.deploymentId ? deployment : item,
        ),
      );
      queryClient.setQueryData(
        deploymentKeys.detail(deployment.deploymentId),
        deployment,
      );
    },
    onSettled: () =>
      queryClient.invalidateQueries({ queryKey: deploymentKeys.all }),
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

  return useMutation<unknown, Error, string, MutationContext>({
    mutationFn: deleteDeployment,
    onMutate: async (deploymentId) => {
      await queryClient.cancelQueries({ queryKey: deploymentKeys.all });
      const previous = queryClient.getQueryData<Deployment[]>(
        deploymentKeys.all,
      );
      queryClient.setQueryData<Deployment[]>(deploymentKeys.all, (current) =>
        current?.filter(
          (deployment) => deployment.deploymentId !== deploymentId,
        ),
      );
      return { previous };
    },
    onError: (_error, _deploymentId, context) => {
      if (context?.previous) {
        queryClient.setQueryData(deploymentKeys.all, context.previous);
      }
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
      queryClient.invalidateQueries({ queryKey: deploymentKeys.all }),
  });
}
