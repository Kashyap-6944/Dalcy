/**
 * Quota policy. Controllers ask this service; they never read plan numbers.
 *
 * Reservation holds a row lock on the user, then inserts the project (when
 * new) and the deployment with upload_size_bytes in the same transaction so
 * concurrent publishes cannot slip past project or storage limits.
 */
import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { withTransaction } from '../db/pool';
import { planRepository } from '../db/repositories/plan.repository';
import { QuotaExceededError } from './quota.errors';
import type { PlanRecord } from './plan.types';
import type { ProjectRecord } from '../services/project-registry.service';
import type { DeploymentRegistryRecord } from '../services/deployment-registry.service';

export type QuotaReservation = {
  project: ProjectRecord;
  deployment: DeploymentRegistryRecord;
  isNewProject: boolean;
};

export class QuotaService {
  assertUploadSize(plan: PlanRecord, uploadBytes: number): void {
    if (uploadBytes > plan.maxUploadBytes) {
      throw new QuotaExceededError(
        'UPLOAD_SIZE_LIMIT_EXCEEDED',
        'Upload exceeds your plan limit',
        {
          limitBytes: plan.maxUploadBytes,
          attemptedBytes: uploadBytes,
        },
        413,
      );
    }
  }

  async assertUploadAccepted(userId: string, uploadBytes: number): Promise<PlanRecord> {
    const plan = await planRepository.getForUser(userId);
    if (!plan) {
      throw new Error('User plan is not assigned.');
    }

    this.assertUploadSize(plan, uploadBytes);

    const usage = await planRepository.getUsage(userId);
    if (usage.storageBytes + uploadBytes > plan.maxTotalStorageBytes) {
      throw new QuotaExceededError(
        'STORAGE_LIMIT_EXCEEDED',
        'Storage limit reached',
        {
          limitBytes: plan.maxTotalStorageBytes,
          currentUsageBytes: usage.storageBytes,
          attemptedBytes: uploadBytes,
        },
      );
    }

    return plan;
  }

  async reservePublish(input: {
    userId: string;
    applicationName: string;
    uploadBytes: number;
    deploymentId: string;
  }): Promise<QuotaReservation> {
    return withTransaction(async (client) => {
      await client.query('SELECT id FROM users WHERE id = $1 FOR UPDATE', [
        input.userId,
      ]);

      const plan = await planRepository.getForUser(input.userId, client);
      if (!plan) {
        throw new Error('User plan is not assigned.');
      }

      this.assertUploadSize(plan, input.uploadBytes);

      const usage = await planRepository.getUsage(input.userId, client);
      const existing = await findProjectByOwnerAndName(
        client,
        input.userId,
        input.applicationName,
      );

      if (!existing && usage.projectCount >= plan.maxProjects) {
        throw new QuotaExceededError(
          'PROJECT_LIMIT_EXCEEDED',
          'Project limit reached',
          {
            limit: plan.maxProjects,
            current: usage.projectCount,
          },
        );
      }

      if (usage.storageBytes + input.uploadBytes > plan.maxTotalStorageBytes) {
        throw new QuotaExceededError(
          'STORAGE_LIMIT_EXCEEDED',
          'Storage limit reached',
          {
            limitBytes: plan.maxTotalStorageBytes,
            currentUsageBytes: usage.storageBytes,
            attemptedBytes: input.uploadBytes,
          },
        );
      }

      let project = existing;
      let isNewProject = false;
      if (!project) {
        project = await insertProject(client, input.userId, input.applicationName);
        isNewProject = true;
      }

      const deployment = await insertReservedDeployment(client, {
        deploymentId: input.deploymentId,
        projectId: project.projectId,
        applicationName: input.applicationName,
        uploadSizeBytes: input.uploadBytes,
      });

      return { project, deployment, isNewProject };
    });
  }
}

export const quotaService = new QuotaService();

type ProjectRow = {
  id: string;
  owner_id: string;
  name: string;
  share_slug: string;
  latest_successful_deployment_id: string | null;
  share_visibility: 'public';
  title: string | null;
  description: string | null;
  icon: string | null;
  cover: string | null;
  published_by: string | null;
  created_at: Date;
  updated_at: Date;
};

async function findProjectByOwnerAndName(
  client: PoolClient,
  ownerId: string,
  name: string,
): Promise<ProjectRecord | undefined> {
  const result = await client.query<ProjectRow>(
    `
    SELECT id, owner_id, name, share_slug, latest_successful_deployment_id,
           share_visibility, title, description, icon, cover, published_by,
           created_at, updated_at
    FROM projects
    WHERE owner_id = $1 AND name = $2
    `,
    [ownerId, name],
  );
  return result.rows[0] ? mapProject(result.rows[0]) : undefined;
}

async function insertProject(
  client: PoolClient,
  ownerId: string,
  name: string,
): Promise<ProjectRecord> {
  const now = new Date();
  const shareSlug = await allocateShareSlug(client, name);
  const record: ProjectRecord = {
    projectId: randomUUID(),
    ownerId,
    name,
    shareSlug,
    latestSuccessfulDeploymentId: null,
    shareVisibility: 'public',
    title: null,
    description: null,
    icon: null,
    cover: null,
    publishedBy: null,
    createdAt: now.toISOString(),
    updatedAt: now.toISOString(),
  };

  await client.query(
    `
    INSERT INTO projects (
      id, owner_id, name, share_slug, latest_successful_deployment_id,
      share_visibility, title, description, icon, cover, published_by,
      last_deployment_number, created_at, updated_at
    ) VALUES (
      $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 0, $12, $13
    )
    `,
    [
      record.projectId,
      record.ownerId,
      record.name,
      record.shareSlug,
      record.latestSuccessfulDeploymentId,
      record.shareVisibility,
      record.title,
      record.description,
      record.icon,
      record.cover,
      record.publishedBy,
      record.createdAt,
      record.updatedAt,
    ],
  );

  return record;
}

async function allocateShareSlug(
  client: PoolClient,
  name: string,
): Promise<string> {
  const base = name.trim().toLowerCase();
  if (!(await isShareSlugTaken(client, base))) {
    return base;
  }

  let suffix = 2;
  while (await isShareSlugTaken(client, `${base}-${suffix}`)) {
    suffix += 1;
  }
  return `${base}-${suffix}`;
}

async function isShareSlugTaken(
  client: PoolClient,
  shareSlug: string,
): Promise<boolean> {
  const result = await client.query(
    `SELECT 1 FROM projects WHERE share_slug = $1 LIMIT 1`,
    [shareSlug],
  );
  return result.rows.length > 0;
}

async function insertReservedDeployment(
  client: PoolClient,
  input: {
    deploymentId: string;
    projectId: string;
    applicationName: string;
    uploadSizeBytes: number;
  },
): Promise<DeploymentRegistryRecord> {
  const now = new Date().toISOString();
  const record: DeploymentRegistryRecord = {
    deploymentId: input.deploymentId,
    projectId: input.projectId,
    deploymentNumber: null,
    applicationName: input.applicationName,
    status: 'UPLOADED',
    framework: null,
    runtime: null,
    imageName: null,
    imageId: null,
    containerId: null,
    containerName: null,
    hostPort: null,
    url: null,
    runtimeSnapshot: null,
    uploadSizeBytes: input.uploadSizeBytes,
    startedAt: null,
    completedAt: null,
    createdAt: now,
    updatedAt: now,
  };

  await client.query(
    `
    INSERT INTO deployments (
      id, project_id, deployment_number, application_name, status,
      upload_size_bytes, created_at, updated_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `,
    [
      record.deploymentId,
      record.projectId,
      record.deploymentNumber,
      record.applicationName,
      record.status,
      record.uploadSizeBytes,
      record.createdAt,
      record.updatedAt,
    ],
  );

  return record;
}

function mapProject(row: ProjectRow): ProjectRecord {
  return {
    projectId: row.id,
    ownerId: row.owner_id,
    name: row.name,
    shareSlug: row.share_slug,
    latestSuccessfulDeploymentId: row.latest_successful_deployment_id,
    shareVisibility: row.share_visibility,
    title: row.title,
    description: row.description,
    icon: row.icon,
    cover: row.cover,
    publishedBy: row.published_by,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
