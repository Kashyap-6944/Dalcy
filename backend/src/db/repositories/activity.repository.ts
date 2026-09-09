import { query } from '../pool';
import type { DeploymentActivity } from '../../services/deployment-activity.service';

const ACTIVITY_RETENTION_PER_DEPLOYMENT = 500;

type ActivityRow = {
  id: string;
  deployment_id: string;
  timestamp: Date;
  stage: string;
  level: string;
  message: string;
  metadata: Record<string, unknown>;
};

export class ActivityRepository {
  async insert(activity: DeploymentActivity): Promise<void> {
    await query(
      `
      INSERT INTO deployment_activities (
        id, deployment_id, timestamp, stage, level, message, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6, $7)
      `,
      [
        activity.id,
        activity.deploymentId,
        activity.timestamp,
        activity.stage,
        activity.level,
        activity.message,
        activity.metadata,
      ],
    );

    await query(
      `
      DELETE FROM deployment_activities
      WHERE id IN (
        SELECT id FROM deployment_activities
        WHERE deployment_id = $1
        ORDER BY timestamp DESC
        OFFSET $2
      )
      `,
      [activity.deploymentId, ACTIVITY_RETENTION_PER_DEPLOYMENT],
    );
  }

  async listAll(): Promise<DeploymentActivity[]> {
    const result = await query<ActivityRow>(
      `
      SELECT id, deployment_id, timestamp, stage, level, message, metadata
      FROM deployment_activities
      ORDER BY timestamp ASC
      `,
    );
    return result.rows.map(mapActivity);
  }
}

export const activityRepository = new ActivityRepository();
export { ACTIVITY_RETENTION_PER_DEPLOYMENT };

function mapActivity(row: ActivityRow): DeploymentActivity {
  return {
    id: row.id,
    deploymentId: row.deployment_id,
    timestamp: row.timestamp.toISOString(),
    stage: row.stage as DeploymentActivity['stage'],
    level: row.level as DeploymentActivity['level'],
    message: row.message,
    metadata: row.metadata ?? {},
  };
}
