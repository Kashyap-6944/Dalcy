import type { Deployment, DeploymentStatus } from "@/types/deployment";

/** Long-lived project owning many immutable deployments + one permanent share. */
export interface Project {
  projectId: string;
  name: string;
  shareSlug: string;
  /** Canonical public URL through Publy (`/p/<slug>`) — never a Docker port. */
  publicUrl: string;
  /** @deprecated Alias of publicUrl. */
  shareUrl: string;
  shareVisibility: "public";
  latestSuccessfulDeploymentId: string | null;
  title: string | null;
  description: string | null;
  icon: string | null;
  cover: string | null;
  publishedBy: string | null;
  displayTitle: string;
  displayDescription: string;
  framework: string | null;
  createdAt: string;
  updatedAt: string;
  latestDeploymentId: string | null;
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
}

export type ProjectMetadataPatch = {
  title?: string | null;
  description?: string | null;
  icon?: string | null;
  cover?: string | null;
  publishedBy?: string | null;
};

export interface ProjectListResponse {
  success: true;
  projects: Project[];
}

export interface ProjectResponse {
  success: true;
  project: Project;
}

export interface ProjectDeploymentsResponse {
  success: true;
  project: Project;
  deployments: Deployment[];
}
