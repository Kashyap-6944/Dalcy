export const migrationId = '006_admin_controls';

export const migrationSql = `
CREATE TABLE IF NOT EXISTS upgrade_requests (
  id UUID PRIMARY KEY,
  user_id UUID NOT NULL REFERENCES users(id),
  current_plan_id TEXT NOT NULL REFERENCES plans(id),
  requested_plan_id TEXT NOT NULL REFERENCES plans(id),
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  resolved_at TIMESTAMPTZ,
  resolved_by_user_id UUID REFERENCES users(id),
  resolution_note TEXT
);

ALTER TABLE upgrade_requests
  DROP CONSTRAINT IF EXISTS upgrade_requests_status_check;

ALTER TABLE upgrade_requests
  ADD CONSTRAINT upgrade_requests_status_check
  CHECK (status IN ('PENDING', 'APPROVED', 'REJECTED', 'CANCELLED'));

CREATE INDEX IF NOT EXISTS upgrade_requests_user_id_idx
  ON upgrade_requests (user_id);

CREATE INDEX IF NOT EXISTS upgrade_requests_status_created_at_idx
  ON upgrade_requests (status, created_at DESC);

CREATE INDEX IF NOT EXISTS upgrade_requests_created_at_idx
  ON upgrade_requests (created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS upgrade_requests_one_pending_per_user_idx
  ON upgrade_requests (user_id)
  WHERE status = 'PENDING';

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY,
  admin_user_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  target_type TEXT NOT NULL,
  target_id TEXT NOT NULL,
  before_state JSONB,
  after_state JSONB,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS admin_audit_logs_created_at_idx
  ON admin_audit_logs (created_at DESC);

CREATE INDEX IF NOT EXISTS admin_audit_logs_admin_user_id_idx
  ON admin_audit_logs (admin_user_id);

CREATE INDEX IF NOT EXISTS admin_audit_logs_target_id_idx
  ON admin_audit_logs (target_id);
`;
