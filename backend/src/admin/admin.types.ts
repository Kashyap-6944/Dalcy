import type { UserRole } from '../identity/user.types';
import type { DeploymentStatus } from '../services/deployment-registry.service';
import type { AccountUsage } from '../plans/plan.types';

export type PaginationMeta = {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
};

export type Paginated<T> = {
  items: T[];
  pagination: PaginationMeta;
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
  role: UserRole;
  plan: {
    key: string;
    displayName: string;
  };
  projectCount: number;
  storageBytes: number;
  createdAt: string;
};

export type AdminUserProject = {
  id: string;
  name: string;
  shareSlug: string;
  publicUrl: string;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
  createdAt: string;
};

export type AdminUserDetail = {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: string;
  createdAt: string;
  plan: AccountUsage['plan'];
  usage: AccountUsage['usage'];
  limits: AccountUsage['limits'];
  remainingProjects: number;
  remainingStorageBytes: number;
  projects: AdminUserProject[];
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
  owner: {
    id: string;
    email: string;
    name: string;
  };
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
  publicUrl: string;
  createdAt: string;
};

export type AdminProjectDeploymentSummary = {
  id: string;
  deploymentNumber: number | null;
  status: DeploymentStatus;
  createdAt: string;
  failureStage: string | null;
  failureSummary: string | null;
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
  owner: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
  };
  latestSuccessfulDeploymentId: string | null;
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
  deployments: AdminProjectDeploymentSummary[];
};

export type AdminRuntimeSummary = {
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

export type AdminDeploymentListItem = {
  id: string;
  projectId: string | null;
  applicationName: string | null;
  deploymentNumber: number | null;
  owner: {
    id: string;
    email: string;
    name: string;
  } | null;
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
  owner: {
    id: string;
    email: string;
    name: string;
    role: UserRole;
  } | null;
  deploymentNumber: number | null;
  applicationName: string | null;
  status: DeploymentStatus;
  uploadSizeBytes: number;
  createdAt: string;
  updatedAt: string;
  startedAt: string | null;
  completedAt: string | null;
  runtime: AdminRuntimeSummary;
  failureStage: string | null;
  failureSummary: string | null;
};

export type AdminListQuery = {
  page: number;
  pageSize: number;
  offset: number;
  search?: string;
};

export type AdminDeploymentListQuery = AdminListQuery & {
  status?: DeploymentStatus;
  userId?: string;
  projectId?: string;
  planKey?: string;
};
