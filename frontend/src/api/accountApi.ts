import { deploymentClient } from "@/api/deploymentApi";

export type AccountUsage = {
  plan: {
    key: string;
    displayName: string;
  };
  usage: {
    projects: number;
    storageBytes: number;
  };
  limits: {
    maxProjects: number;
    maxTotalStorageBytes: number;
    maxUploadBytes: number;
  };
  remainingProjects: number;
  remainingStorageBytes: number;
};

export async function getAccountUsage(): Promise<AccountUsage> {
  const { data } = await deploymentClient.get<{ success: true } & AccountUsage>(
    "/account/usage",
  );
  return data;
}

export type UpgradeRequestStatus =
  | "PENDING"
  | "APPROVED"
  | "REJECTED"
  | "CANCELLED";

export type PublicUpgradeRequest = {
  id: string;
  status: UpgradeRequestStatus;
  currentPlan: { key: string; displayName: string };
  requestedPlan: { key: string; displayName: string };
  createdAt: string;
  resolvedAt: string | null;
};

export async function getUpgradeRequests(): Promise<{
  pending: PublicUpgradeRequest | null;
  latest: PublicUpgradeRequest | null;
  requests: PublicUpgradeRequest[];
}> {
  const { data } = await deploymentClient.get<{
    success: true;
    pending: PublicUpgradeRequest | null;
    latest: PublicUpgradeRequest | null;
    requests: PublicUpgradeRequest[];
  }>("/account/upgrade-requests");
  return data;
}

export async function createUpgradeRequest(
  requestedPlan: string,
): Promise<PublicUpgradeRequest> {
  const { data } = await deploymentClient.post<{
    success: true;
    request: PublicUpgradeRequest;
  }>("/account/upgrade-requests", { requestedPlan });
  return data.request;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  const rounded = value >= 10 ? value.toFixed(0) : value.toFixed(1);
  return `${rounded} ${units[unitIndex]}`;
}
