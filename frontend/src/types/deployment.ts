export type DeploymentStatus =
  | "UPLOADED"
  | "ANALYZED"
  | "PLANNED"
  | "BUILDING"
  | "RUNNING"
  | "STOPPED"
  | "FAILED"
  | "DELETED";

export interface Deployment {
  deploymentId: string;
  projectId?: string | null;
  deploymentNumber?: number | null;
  applicationName?: string | null;
  status: DeploymentStatus;
  framework: string | null;
  runtime: string | null;
  imageName: string | null;
  imageId: string | null;
  containerId: string | null;
  containerName: string | null;
  hostPort: number | null;
  url: string | null;
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
}

export interface DeploymentListResponse {
  success: true;
  deployments: Deployment[];
}

/** Immutable runtime configuration snapshot for one deployment. */
export interface DeploymentRuntimeConfig {
  baseImage: string;
  installCommand: string;
  buildCommand: string;
  startCommand: string;
  exposedPort: number;
  healthCheck: string;
  environment: Record<string, string>;
  packageManager?: string;
  packageManagerVersion?: string | null;
  packageManagerProvisioning?: string;
}

export interface DeploymentResponse {
  success: true;
  deployment: Deployment;
  runtime?: DeploymentRuntimeConfig | null;
}

export interface DeploymentDetail {
  deployment: Deployment;
  runtime: DeploymentRuntimeConfig | null;
}

export interface DeploymentDeleteResponse {
  success: true;
  deploymentId: string;
}
