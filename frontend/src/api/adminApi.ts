import { deploymentClient } from "@/api/deploymentApi";
import type { DeploymentStatus } from "@/types/deployment";

export type AdminPagination = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type AdminOverview = {
  users: {
    total: number;
    byPlan: Record<string, number>;
  };
  projects: {
    total: number;
  };
  deployments: {
    total: number;
    running: number;
    failed: number;
    stopped: number;
  };
};

export type AdminUserListItem = {
  id: string;
  email: string;
  name: string;
  role: string;
  plan: { key: string; displayName: string };
  projectCount: number;
  storageBytes: number;
  createdAt: string;
};

export type AdminUserDetail = {
  id: string;
  email: string;
  name: string;
  role: string;
  status: string;
  createdAt: string;
  plan: { key: string; displayName: string };
  usage: { projects: number; storageBytes: number };
  limits: {
    maxProjects: number;
    maxTotalStorageBytes: number;
    maxUploadBytes: number;
  };
  remainingProjects: number;
  remainingStorageBytes: number;
  projects: Array<{
    id: string;
    name: string;
    shareSlug: string;
    publicUrl: string;
    latestStatus: DeploymentStatus | null;
    deploymentCount: number;
    createdAt: string;
  }>;
  deployments: {
    total: number;
    running: number;
    failed: number;
    stopped: number;
  };
};

export type AdminProjectListItem = {
  id: string;
  name: string;
  owner: { id: string; email: string; name: string };
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
  publicUrl: string;
  createdAt: string;
};

export type AdminProjectDetail = {
  id: string;
  name: string;
  shareSlug: string;
  publicUrl: string;
  title: string | null;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  owner: { id: string; email: string; name: string; role: string };
  latestSuccessfulDeploymentId: string | null;
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
  deployments: Array<{
    id: string;
    deploymentNumber: number | null;
    status: DeploymentStatus;
    createdAt: string;
    failureStage: string | null;
    failureSummary: string | null;
  }>;
};

export type AdminDeploymentListItem = {
  id: string;
  projectId: string | null;
  applicationName: string | null;
  deploymentNumber: number | null;
  owner: { id: string; email: string; name: string } | null;
  planKey: string | null;
  status: DeploymentStatus;
  uploadSizeBytes: number;
  imageName: string | null;
  containerId: string | null;
  publicUrl: string | null;
  createdAt: string;
  failureStage: string | null;
  failureSummary: string | null;
};

export type AdminDeploymentDetail = {
  id: string;
  project: {
    id: string;
    name: string;
    shareSlug: string;
    publicUrl: string;
  } | null;
  owner: { id: string; email: string; name: string; role: string } | null;
  deploymentNumber: number | null;
  applicationName: string | null;
  status: DeploymentStatus;
  uploadSizeBytes: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  runtime: {
    framework: string | null;
    runtime: string | null;
    imageName: string | null;
    imageId: string | null;
    containerId: string | null;
    containerName: string | null;
    hostPort: number | null;
    baseImage: string | null;
    startCommand: string | null;
    exposedPort: number | null;
    healthCheck: string | null;
  };
  failureStage: string | null;
  failureSummary: string | null;
};

export type AdminListParams = {
  page?: number;
  pageSize?: number;
  q?: string;
  status?: string;
  user?: string;
  project?: string;
  plan?: string;
};

export async function getAdminOverview(): Promise<AdminOverview> {
  const { data } = await deploymentClient.get<{
    success: true;
    overview: AdminOverview;
  }>("/admin/overview");
  return data.overview;
}

export async function getAdminUsers(
  params: AdminListParams,
): Promise<{ items: AdminUserListItem[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminUserListItem[];
    pagination: AdminPagination;
  }>("/admin/users", { params: cleanParams(params) });
  return data;
}

export async function getAdminUser(userId: string): Promise<AdminUserDetail> {
  const { data } = await deploymentClient.get<{
    success: true;
    user: AdminUserDetail;
  }>(`/admin/users/${encodeURIComponent(userId)}`);
  return data.user;
}

export async function getAdminProjects(
  params: AdminListParams,
): Promise<{ items: AdminProjectListItem[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminProjectListItem[];
    pagination: AdminPagination;
  }>("/admin/projects", { params: cleanParams(params) });
  return data;
}

export async function getAdminProject(
  projectId: string,
): Promise<AdminProjectDetail> {
  const { data } = await deploymentClient.get<{
    success: true;
    project: AdminProjectDetail;
  }>(`/admin/projects/${encodeURIComponent(projectId)}`);
  return data.project;
}

export async function getAdminDeployments(
  params: AdminListParams,
): Promise<{ items: AdminDeploymentListItem[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminDeploymentListItem[];
    pagination: AdminPagination;
  }>("/admin/deployments", { params: cleanParams(params) });
  return data;
}

export async function getAdminFailures(
  params: AdminListParams,
): Promise<{ items: AdminDeploymentListItem[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminDeploymentListItem[];
    pagination: AdminPagination;
  }>("/admin/failures", { params: cleanParams(params) });
  return data;
}

export async function getAdminDeployment(
  deploymentId: string,
): Promise<AdminDeploymentDetail> {
  const { data } = await deploymentClient.get<{
    success: true;
    deployment: AdminDeploymentDetail;
  }>(`/admin/deployments/${encodeURIComponent(deploymentId)}`);
  return data.deployment;
}

export type AdminUpgradeRequest = {
  id: string;
  status: "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";
  currentPlan: { key: string; displayName: string };
  requestedPlan: { key: string; displayName: string };
  createdAt: string;
  resolvedAt: string | null;
  user: { id: string; email: string; name: string };
  resolutionNote: string | null;
};

export type AdminAuditLog = {
  id: string;
  createdAt: string;
  admin: { id: string; email: string; name: string };
  action: string;
  targetType: string;
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
};

export async function getAdminUpgradeRequests(
  params: AdminListParams,
): Promise<{ items: AdminUpgradeRequest[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminUpgradeRequest[];
    pagination: AdminPagination;
  }>("/admin/upgrade-requests", { params: cleanParams(params) });
  return data;
}

export async function approveUpgradeRequest(requestId: string) {
  const { data } = await deploymentClient.post<{
    success: true;
    request: AdminUpgradeRequest;
  }>(`/admin/upgrade-requests/${encodeURIComponent(requestId)}/approve`);
  return data.request;
}

export async function rejectUpgradeRequest(requestId: string) {
  const { data } = await deploymentClient.post<{
    success: true;
    request: AdminUpgradeRequest;
  }>(`/admin/upgrade-requests/${encodeURIComponent(requestId)}/reject`);
  return data.request;
}

export async function changeAdminUserPlan(userId: string, plan: string) {
  const { data } = await deploymentClient.post<{
    success: true;
    user: AdminUserDetail;
  }>(`/admin/users/${encodeURIComponent(userId)}/plan`, { plan });
  return data.user;
}

export async function stopAdminDeployment(deploymentId: string) {
  const { data } = await deploymentClient.post<{
    success: true;
    deployment: { id?: string; status: DeploymentStatus };
  }>(`/admin/deployments/${encodeURIComponent(deploymentId)}/stop`);
  return data;
}

export async function restartAdminDeployment(deploymentId: string) {
  const { data } = await deploymentClient.post<{
    success: true;
    deployment: { id?: string; status: DeploymentStatus };
  }>(`/admin/deployments/${encodeURIComponent(deploymentId)}/restart`);
  return data;
}

export async function getAdminAuditLogs(
  params: AdminListParams,
): Promise<{ items: AdminAuditLog[]; pagination: AdminPagination }> {
  const { data } = await deploymentClient.get<{
    success: true;
    items: AdminAuditLog[];
    pagination: AdminPagination;
  }>("/admin/audit-logs", { params: cleanParams(params) });
  return data;
}

function cleanParams(params: AdminListParams): Record<string, string | number> {
  const next: Record<string, string | number> = {};
  if (params.page) next.page = params.page;
  if (params.pageSize) next.pageSize = params.pageSize;
  if (params.q) next.q = params.q;
  if (params.status) next.status = params.status;
  if (params.user) next.user = params.user;
  if (params.project) next.project = params.project;
  if (params.plan) next.plan = params.plan;
  return next;
}
