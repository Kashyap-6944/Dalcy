export type UpgradeRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

export type UpgradeRequestRecord = {
  id: string;
  userId: string;
  currentPlanId: string;
  requestedPlanId: string;
  status: UpgradeRequestStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  resolvedByUserId: string | null;
  resolutionNote: string | null;
};

export type PublicUpgradeRequest = {
  id: string;
  status: UpgradeRequestStatus;
  currentPlan: { key: string; displayName: string };
  requestedPlan: { key: string; displayName: string };
  createdAt: string;
  resolvedAt: string | null;
};

export type AdminUpgradeRequest = PublicUpgradeRequest & {
  user: { id: string; email: string; name: string };
  resolutionNote: string | null;
  resolvedByUserId: string | null;
};
