import axios from "axios";
import type {
  Deployment,
  DeploymentDeleteResponse,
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

export async function getDeployment(
  deploymentId: string,
): Promise<Deployment> {
  const { data } = await deploymentClient.get<DeploymentResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}`,
  );
  return data.deployment;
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
