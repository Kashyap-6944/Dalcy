export const migrationId = '002_drop_invalid_deployment_ids';

export const migrationSql = `
-- Deployment IDs are UUIDs (publy-{uuid} containers). Remove any row adopted
-- from an infrastructure container such as a former publy-postgres name.
DELETE FROM deployments
WHERE id !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
`;
