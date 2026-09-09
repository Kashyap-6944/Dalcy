import { query } from '../pool';
import type {
  DeploymentRegistryRecord,
  DeploymentRuntimeSnapshot,
  DeploymentStatus,
} from '../../services/deployment-registry.service';
import type {
  ProjectFramework,
  ProjectRuntime,
} from '../../services/project-analyzer.service';

type DeploymentRow = {
  id: string;
  project_id: string | null;
  deployment_number: number | null;
  application_name: string | null;
  status: string;
  framework: string | null;
  runtime: string | null;
  image_name: string | null;
  image_id: string | null;
  container_id: string | null;
  container_name: string | null;
  host_port: number | null;
  url: string | null;
  runtime_snapshot: DeploymentRuntimeSnapshot | null;
  upload_size_bytes: string | number;
  started_at: Date | null;
  completed_at: Date | null;
  created_at: Date;
  updated_at: Date;
};

export class DeploymentRepository {
  async upsert(record: DeploymentRegistryRecord): Promise<void> {
    await query(
      `
      INSERT INTO deployments (
        id, project_id, deployment_number, application_name, status,
        framework, runtime, image_name, image_id, container_id, container_name,
        host_port, url, runtime_snapshot, upload_size_bytes, started_at, completed_at,
        created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19
      )
      ON CONFLICT (id) DO UPDATE SET
        project_id = EXCLUDED.project_id,
        deployment_number = EXCLUDED.deployment_number,
        application_name = EXCLUDED.application_name,
        status = EXCLUDED.status,
        framework = EXCLUDED.framework,
        runtime = EXCLUDED.runtime,
        image_name = EXCLUDED.image_name,
        image_id = EXCLUDED.image_id,
        container_id = EXCLUDED.container_id,
        container_name = EXCLUDED.container_name,
        host_port = EXCLUDED.host_port,
        url = EXCLUDED.url,
        runtime_snapshot = EXCLUDED.runtime_snapshot,
        upload_size_bytes = EXCLUDED.upload_size_bytes,
        started_at = EXCLUDED.started_at,
        completed_at = EXCLUDED.completed_at,
        updated_at = EXCLUDED.updated_at
      `,
      [
        record.deploymentId,
        record.projectId,
        record.deploymentNumber,
        record.applicationName,
        record.status,
        record.framework,
        record.runtime,
        record.imageName,
        record.imageId,
        record.containerId,
        record.containerName,
        record.hostPort,
        record.url,
        record.runtimeSnapshot,
        record.uploadSizeBytes,
        record.startedAt,
        record.completedAt,
        record.createdAt,
        record.updatedAt,
      ],
    );
  }

  async delete(deploymentId: string): Promise<boolean> {
    const result = await query('DELETE FROM deployments WHERE id = $1', [
      deploymentId,
    ]);
    return (result.rowCount ?? 0) > 0;
  }

  async list(): Promise<DeploymentRegistryRecord[]> {
    const result = await query<DeploymentRow>(
      `
      SELECT id, project_id, deployment_number, application_name, status,
             framework, runtime, image_name, image_id, container_id,
             container_name, host_port, url, runtime_snapshot, upload_size_bytes,
             started_at, completed_at, created_at, updated_at
      FROM deployments
      `,
    );
    return result.rows.map(mapDeployment);
  }
}

export const deploymentRepository = new DeploymentRepository();

function mapDeployment(row: DeploymentRow): DeploymentRegistryRecord {
  return {
    deploymentId: row.id,
    projectId: row.project_id,
    deploymentNumber: row.deployment_number,
    applicationName: row.application_name,
    status: row.status as DeploymentStatus,
    framework: row.framework as ProjectFramework | null,
    runtime: row.runtime as ProjectRuntime | null,
    imageName: row.image_name,
    imageId: row.image_id,
    containerId: row.container_id,
    containerName: row.container_name,
    hostPort: row.host_port,
    url: row.url,
    runtimeSnapshot: row.runtime_snapshot,
    uploadSizeBytes: Number(row.upload_size_bytes ?? 0),
    startedAt: row.started_at ? row.started_at.toISOString() : null,
    completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
