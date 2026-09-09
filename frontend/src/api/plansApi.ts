import { deploymentClient } from "@/api/deploymentApi";

export type PublicPlan = {
  key: string;
  displayName: string;
  limits: {
    maxProjects: number;
    maxTotalStorageBytes: number;
    maxUploadBytes: number;
  };
};

export async function getPublicPlans(): Promise<PublicPlan[]> {
  const { data } = await deploymentClient.get<{
    success: true;
    plans: PublicPlan[];
  }>("/plans");
  return data.plans;
}
