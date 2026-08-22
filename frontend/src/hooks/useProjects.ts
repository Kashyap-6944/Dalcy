"use client";

import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  getProject,
  getProjectDeployments,
  getProjects,
  updateProjectMetadata,
} from "@/api/projectApi";
import type { Project, ProjectMetadataPatch } from "@/types/project";

export const projectKeys = {
  all: ["projects"] as const,
  detail: (projectId: string) => ["projects", projectId] as const,
  deployments: (projectId: string) =>
    ["projects", projectId, "deployments"] as const,
};

export function useProjects() {
  return useQuery({
    queryKey: projectKeys.all,
    queryFn: getProjects,
    refetchInterval: 5_000,
    staleTime: 4_000,
  });
}

export function useProject(projectId: string | null) {
  return useQuery({
    queryKey: projectKeys.detail(projectId ?? ""),
    queryFn: () => getProject(projectId!),
    enabled: Boolean(projectId),
    refetchInterval: 5_000,
    staleTime: 4_000,
  });
}

export function useProjectDeployments(projectId: string | null) {
  return useQuery({
    queryKey: projectKeys.deployments(projectId ?? ""),
    queryFn: () => getProjectDeployments(projectId!),
    enabled: Boolean(projectId),
    refetchInterval: 5_000,
    placeholderData: keepPreviousData,
  });
}

export function useUpdateProjectMetadata(projectId: string | null) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (patch: ProjectMetadataPatch) =>
      updateProjectMetadata(projectId!, patch),
    onSuccess: (project: Project) => {
      queryClient.setQueryData(projectKeys.detail(project.projectId), project);
      queryClient.setQueryData(
        projectKeys.deployments(project.projectId),
        (current: { project: Project; deployments: unknown } | undefined) =>
          current ? { ...current, project } : current,
      );
      queryClient.invalidateQueries({ queryKey: projectKeys.all });
      queryClient.invalidateQueries({
        queryKey: ["share", project.shareSlug],
      });
    },
  });
}
