export type AdminAuditAction =
  | 'UPGRADE_REQUEST_APPROVED'
  | 'UPGRADE_REQUEST_REJECTED'
  | 'UPGRADE_REQUEST_CANCELLED'
  | 'USER_PLAN_CHANGED'
  | 'DEPLOYMENT_STOPPED'
  | 'DEPLOYMENT_RESTARTED';

export type AdminAuditTargetType = 'UPGRADE_REQUEST' | 'USER' | 'DEPLOYMENT';

export type AdminAuditInsert = {
  adminUserId: string;
  action: AdminAuditAction;
  targetType: AdminAuditTargetType;
  targetId: string;
  beforeState?: Record<string, unknown> | null;
  afterState?: Record<string, unknown> | null;
  metadata?: Record<string, unknown>;
};

export type AdminAuditLogRecord = {
  id: string;
  createdAt: string;
  admin: { id: string; email: string; name: string };
  action: AdminAuditAction;
  targetType: AdminAuditTargetType;
  targetId: string;
  beforeState: Record<string, unknown> | null;
  afterState: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
};
