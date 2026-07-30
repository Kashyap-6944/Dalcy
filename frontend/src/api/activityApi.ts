import { deploymentClient } from "@/api/deploymentApi";
import type {
  DeploymentActivity,
  DeploymentActivityResponse,
} from "@/types/activity";

export async function getDeploymentActivity(
  deploymentId: string,
): Promise<DeploymentActivity[]> {
  const { data } = await deploymentClient.get<DeploymentActivityResponse>(
    `/deploy/${encodeURIComponent(deploymentId)}/activity`,
  );
  return data.activities;
}
