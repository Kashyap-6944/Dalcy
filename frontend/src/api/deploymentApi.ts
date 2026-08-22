import axios from "axios";
import type {
  Deployment,
  DeploymentDeleteResponse,
  DeploymentDetail,
  DeploymentListResponse,
  DeploymentResponse,
} from "@/types/deployment";

export const deploymentClient = axios.create({
  baseURL:
    process.env.NEXT_PUBLIC_DEPLOYMENT_API_BASE_URL?.replace(/\/$/, "") ??
    "/api/publy",
  headers: { Accept: "application/json" },
});

export async function getDeployments(): Promise<Deployment[]> {
  const { data } =
    await deploymentClient.get<DeploymentListResponse>("/deployments");
  return data.deployments;
}

export async function getDeploymentDetail(
  deploymentId: string,
): Promise<DeploymentDetail> {
  const { data } = await deploymentClient.get<DeploymentResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}`,
  );
  return { deployment: data.deployment, runtime: data.runtime ?? null };
}

/**
 * Kick off the existing deployment orchestrator for an uploaded project.
 * Same endpoint the CLI calls after POST /upload — fire-and-poll recommended.
 */
export async function startDeployment(deploymentId: string): Promise<void> {
  await deploymentClient.post(
    `/deploy/${encodeURIComponent(deploymentId)}/run`,
    undefined,
    { timeout: 0 },
  );
}

export async function stopDeployment(
  deploymentId: string,
): Promise<Deployment> {
  const { data } = await deploymentClient.post<DeploymentResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}/stop`,
  );
  return data.deployment;
}

export async function restartDeployment(
  deploymentId: string,
): Promise<Deployment> {
  const { data } = await deploymentClient.post<DeploymentResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}/restart`,
  );
  return data.deployment;
}

export async function deleteDeployment(
  deploymentId: string,
): Promise<DeploymentDeleteResponse> {
  const { data } = await deploymentClient.delete<DeploymentDeleteResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}`,
  );
  return data;
}

export function getApiErrorMessage(error: unknown): string {
  if (axios.isAxiosError<{ error?: string }>(error)) {
    return (
      error.response?.data?.error ??
      (error.response
        ? `Request failed with status ${error.response.status}.`
        : "Could not reach the deployment service.")
    );
  }

  return error instanceof Error ? error.message : "Something went wrong.";
}
