export const migrationId = '004_plans';

export const migrationSql = `
CREATE TABLE IF NOT EXISTS plans (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  max_projects INTEGER NOT NULL,
  max_total_storage_bytes BIGINT NOT NULL,
  max_upload_bytes BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO plans (
  id, key, display_name, max_projects, max_total_storage_bytes, max_upload_bytes
) VALUES
  ('free', 'FREE', 'Free', 3, 104857600, 26214400),
  ('basic', 'BASIC', 'Basic', 10, 1073741824, 104857600),
  ('premium', 'PREMIUM', 'Premium', 50, 10737418240, 262144000)
ON CONFLICT (id) DO NOTHING;

ALTER TABLE users
  ADD COLUMN IF NOT EXISTS plan_id TEXT REFERENCES plans(id);

UPDATE users
SET plan_id = 'free'
WHERE plan_id IS NULL;

ALTER TABLE users
  ALTER COLUMN plan_id SET DEFAULT 'free';

ALTER TABLE users
  ALTER COLUMN plan_id SET NOT NULL;

ALTER TABLE deployments
  ADD COLUMN IF NOT EXISTS upload_size_bytes BIGINT NOT NULL DEFAULT 0;
`;
