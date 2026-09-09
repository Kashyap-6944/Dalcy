import { query } from '../pool';
import type { DeploymentLog } from '../../services/deployment-log.service';

/**
 * Keep a bounded diagnostic trail per deployment. Raw Docker output is not
 * stored forever; the newest 2,000 lines are retained.
 */
export const LOG_RETENTION_PER_DEPLOYMENT = 2000;

type LogRow = {
  id: string;
  deployment_id: string;
  timestamp: Date;
  source: string;
  level: string;
  message: string;
};

export class LogRepository {
  async insert(entry: DeploymentLog): Promise<void> {
    await query(
      `
      INSERT INTO deployment_logs (
        id, deployment_id, timestamp, source, level, message
      ) VALUES ($1, $2, $3, $4, $5, $6)
      `,
      [
        entry.id,
        entry.deploymentId,
        entry.timestamp,
        entry.source,
        entry.level,
        entry.message,
      ],
    );

    await query(
      `
      DELETE FROM deployment_logs
      WHERE id IN (
        SELECT id FROM deployment_logs
        WHERE deployment_id = $1
        ORDER BY timestamp DESC
        OFFSET $2
      )
      `,
      [entry.deploymentId, LOG_RETENTION_PER_DEPLOYMENT],
    );
  }

  async listAll(): Promise<DeploymentLog[]> {
    const result = await query<LogRow>(
      `
      SELECT id, deployment_id, timestamp, source, level, message
      FROM deployment_logs
      ORDER BY timestamp ASC
      `,
    );
    return result.rows.map(mapLog);
  }
}

export const logRepository = new LogRepository();

function mapLog(row: LogRow): DeploymentLog {
  return {
    id: row.id,
    deploymentId: row.deployment_id,
    timestamp: row.timestamp.toISOString(),
    source: row.source as DeploymentLog['source'],
    level: row.level as DeploymentLog['level'],
    message: row.message,
  };
}
