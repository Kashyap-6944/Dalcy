import { deploymentClient } from "@/api/deploymentApi";
import type {
  Project,
  ProjectDeploymentsResponse,
  ProjectListResponse,
  ProjectMetadataPatch,
  ProjectResponse,
} from "@/types/project";

export async function getProjects(): Promise<Project[]> {
  const { data } =
    await deploymentClient.get<ProjectListResponse>("/projects");
  return data.projects;
}

export async function getProject(projectId: string): Promise<Project> {
  const { data } = await deploymentClient.get<ProjectResponse>(
    `/projects/${encodeURIComponent(projectId)}`,
  );
  return data.project;
}

export async function updateProjectMetadata(
  projectId: string,
  patch: ProjectMetadataPatch,
): Promise<Project> {
  const { data } = await deploymentClient.patch<ProjectResponse>(
    `/projects/${encodeURIComponent(projectId)}`,
    patch,
  );
  return data.project;
}

export async function getProjectDeployments(
  projectId: string,
): Promise<ProjectDeploymentsResponse> {
  const { data } = await deploymentClient.get<ProjectDeploymentsResponse>(
    `/projects/${encodeURIComponent(projectId)}/deployments`,
  );
  return data;
}
