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
  withCredentials: true,
});

deploymentClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const url = String(error.config?.url ?? "");
      if (
        typeof window !== "undefined" &&
        !url.includes("/auth/") &&
        !window.location.pathname.startsWith("/login") &&
        !window.location.pathname.startsWith("/signup")
      ) {
        const next = `${window.location.pathname}${window.location.search}`;
        window.location.href = `/login?next=${encodeURIComponent(next)}`;
      }
    }
    return Promise.reject(error);
  },
);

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
  if (axios.isAxiosError<{
    error?: string;
    code?: string;
    failure?: { explanation?: string; hint?: string };
  }>(error)) {
    const data = error.response?.data;
    if (data?.failure?.explanation) {
      return [data.failure.explanation, data.failure.hint].filter(Boolean).join(" ");
    }
    if (data?.code === "PROJECT_LIMIT_EXCEEDED") {
      return data.error ?? "Project limit reached.";
    }
    if (data?.code === "STORAGE_LIMIT_EXCEEDED") {
      return data.error ?? "Storage limit reached.";
    }
    if (data?.code === "UPLOAD_SIZE_LIMIT_EXCEEDED") {
      return data.error ?? "Upload exceeds your plan limit.";
    }
    if (
      data?.code === "UPGRADE_REQUEST_ALREADY_PENDING" ||
      data?.code === "CANNOT_REQUEST_CURRENT_PLAN" ||
      data?.code === "PLAN_DOWNGRADE_NOT_ALLOWED_FOR_REQUEST" ||
      data?.code === "UPGRADE_REQUEST_NOT_PENDING" ||
      data?.code === "INVALID_REQUESTED_PLAN"
    ) {
      return data.error ?? "Upgrade request could not be completed.";
    }
    return (
      data?.error ??
      (error.response
        ? `Request failed with status ${error.response.status}.`
        : "Could not reach the deployment service.")
    );
  }

  return error instanceof Error ? error.message : "Something went wrong.";
}
