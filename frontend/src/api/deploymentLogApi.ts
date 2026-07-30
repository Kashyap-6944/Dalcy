import { deploymentClient } from "@/api/deploymentApi";
import type { DeploymentLog } from "@/types/deployment-log";

export async function getDeploymentLogs(
  deploymentId: string,
): Promise<DeploymentLog[]> {
  const { data } = await deploymentClient.get<DeploymentLog[]>(
    `/deploy/${encodeURIComponent(deploymentId)}/logs`,
  );
  return data;
}
