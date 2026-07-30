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

export interface DeploymentResponse {
  success: true;
  deployment: Deployment;
}

export interface DeploymentDeleteResponse {
  success: true;
  deploymentId: string;
}
