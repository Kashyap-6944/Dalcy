export const migrationId = '001_init';

export const migrationSql = `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY,
  email TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL,
  status TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS projects (
  id UUID PRIMARY KEY,
  owner_id UUID NOT NULL REFERENCES users(id),
  name TEXT NOT NULL,
  share_slug TEXT NOT NULL UNIQUE,
  latest_successful_deployment_id TEXT,
  share_visibility TEXT NOT NULL DEFAULT 'public',
  title TEXT,
  description TEXT,
  icon TEXT,
  cover TEXT,
  published_by TEXT,
  last_deployment_number INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, name)
);

CREATE TABLE IF NOT EXISTS deployments (
  id TEXT PRIMARY KEY,
  project_id UUID REFERENCES projects(id),
  deployment_number INTEGER,
  application_name TEXT,
  status TEXT NOT NULL,
  framework TEXT,
  runtime TEXT,
  image_name TEXT,
  image_id TEXT,
  container_id TEXT,
  container_name TEXT,
  host_port INTEGER,
  url TEXT,
  runtime_snapshot JSONB,
  started_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (project_id, deployment_number)
);

ALTER TABLE projects
  DROP CONSTRAINT IF EXISTS projects_latest_successful_deployment_id_fkey;

ALTER TABLE projects
  ADD CONSTRAINT projects_latest_successful_deployment_id_fkey
  FOREIGN KEY (latest_successful_deployment_id)
  REFERENCES deployments(id)
  ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS deployment_activities (
  id UUID PRIMARY KEY,
  deployment_id TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  stage TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb
);

CREATE INDEX IF NOT EXISTS deployment_activities_deployment_id_timestamp_idx
  ON deployment_activities (deployment_id, timestamp);

CREATE TABLE IF NOT EXISTS deployment_logs (
  id UUID PRIMARY KEY,
  deployment_id TEXT NOT NULL,
  timestamp TIMESTAMPTZ NOT NULL,
  source TEXT NOT NULL,
  level TEXT NOT NULL,
  message TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS deployment_logs_deployment_id_timestamp_idx
  ON deployment_logs (deployment_id, timestamp);
`;
