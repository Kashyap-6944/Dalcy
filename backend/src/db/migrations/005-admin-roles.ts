export const migrationId = '005_admin_roles';

export const migrationSql = `
UPDATE users
SET role = CASE
  WHEN lower(role) = 'admin' THEN 'ADMIN'
  ELSE 'USER'
END
WHERE role NOT IN ('USER', 'ADMIN');

ALTER TABLE users
  ALTER COLUMN role SET DEFAULT 'USER';

ALTER TABLE users
  DROP CONSTRAINT IF EXISTS users_role_check;

ALTER TABLE users
  ADD CONSTRAINT users_role_check CHECK (role IN ('USER', 'ADMIN'));

CREATE INDEX IF NOT EXISTS users_created_at_idx
  ON users (created_at DESC);

CREATE INDEX IF NOT EXISTS projects_created_at_idx
  ON projects (created_at DESC);

CREATE INDEX IF NOT EXISTS projects_name_idx
  ON projects (name);

CREATE INDEX IF NOT EXISTS deployments_created_at_idx
  ON deployments (created_at DESC);

CREATE INDEX IF NOT EXISTS deployments_status_created_at_idx
  ON deployments (status, created_at DESC);
`;
