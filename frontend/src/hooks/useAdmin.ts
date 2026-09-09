"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  approveUpgradeRequest,
  changeAdminUserPlan,
  getAdminAuditLogs,
  getAdminDeployment,
  getAdminDeployments,
  getAdminFailures,
  getAdminOverview,
  getAdminProject,
  getAdminProjects,
  getAdminUpgradeRequests,
  getAdminUser,
  getAdminUsers,
  rejectUpgradeRequest,
  restartAdminDeployment,
  stopAdminDeployment,
  type AdminListParams,
} from "@/api/adminApi";

export const adminKeys = {
  overview: ["admin", "overview"] as const,
  users: (params: AdminListParams) => ["admin", "users", params] as const,
  user: (id: string) => ["admin", "user", id] as const,
  projects: (params: AdminListParams) => ["admin", "projects", params] as const,
  project: (id: string) => ["admin", "project", id] as const,
  deployments: (params: AdminListParams) =>
    ["admin", "deployments", params] as const,
  deployment: (id: string) => ["admin", "deployment", id] as const,
  failures: (params: AdminListParams) => ["admin", "failures", params] as const,
  upgradeRequests: (params: AdminListParams) =>
    ["admin", "upgrade-requests", params] as const,
  auditLogs: (params: AdminListParams) => ["admin", "audit-logs", params] as const,
};

export function useAdminOverview(enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.overview,
    queryFn: getAdminOverview,
    enabled,
    staleTime: 15_000,
  });
}

export function useAdminUsers(params: AdminListParams, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.users(params),
    queryFn: () => getAdminUsers(params),
    enabled,
  });
}

export function useAdminUser(userId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.user(userId),
    queryFn: () => getAdminUser(userId),
    enabled: enabled && Boolean(userId),
  });
}

export function useAdminProjects(params: AdminListParams, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.projects(params),
    queryFn: () => getAdminProjects(params),
    enabled,
  });
}

export function useAdminProject(projectId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.project(projectId),
    queryFn: () => getAdminProject(projectId),
    enabled: enabled && Boolean(projectId),
  });
}

export function useAdminDeployments(params: AdminListParams, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.deployments(params),
    queryFn: () => getAdminDeployments(params),
    enabled,
  });
}

export function useAdminDeployment(deploymentId: string, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.deployment(deploymentId),
    queryFn: () => getAdminDeployment(deploymentId),
    enabled: enabled && Boolean(deploymentId),
  });
}

export function useAdminFailures(params: AdminListParams, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.failures(params),
    queryFn: () => getAdminFailures(params),
    enabled,
  });
}

export function useAdminUpgradeRequests(
  params: AdminListParams,
  enabled: boolean,
) {
  return useQuery({
    queryKey: adminKeys.upgradeRequests(params),
    queryFn: () => getAdminUpgradeRequests(params),
    enabled,
  });
}

export function useAdminAuditLogs(params: AdminListParams, enabled: boolean) {
  return useQuery({
    queryKey: adminKeys.auditLogs(params),
    queryFn: () => getAdminAuditLogs(params),
    enabled,
  });
}

export function useApproveUpgradeRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: approveUpgradeRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useRejectUpgradeRequest() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: rejectUpgradeRequest,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useChangeAdminUserPlan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ userId, plan }: { userId: string; plan: string }) =>
      changeAdminUserPlan(userId, plan),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useStopAdminDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: stopAdminDeployment,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}

export function useRestartAdminDeployment() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: restartAdminDeployment,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["admin"] });
    },
  });
}
