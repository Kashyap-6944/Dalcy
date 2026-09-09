import type { PoolClient } from 'pg';
import { query, withTransaction } from '../pool';
import type { ProjectRecord } from '../../services/project-registry.service';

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
  last_deployment_number: number;
  created_at: Date;
  updated_at: Date;
};

export type PersistedProjectRecord = ProjectRecord & {
  lastDeploymentNumber: number;
};

export class ProjectRepository {
  async insert(record: ProjectRecord, lastDeploymentNumber = 0): Promise<void> {
    await query(
      `
      INSERT INTO projects (
        id, owner_id, name, share_slug, latest_successful_deployment_id,
        share_visibility, title, description, icon, cover, published_by,
        last_deployment_number, created_at, updated_at
      ) VALUES (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14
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
        lastDeploymentNumber,
        record.createdAt,
        record.updatedAt,
      ],
    );
  }

  async update(record: ProjectRecord): Promise<void> {
    await query(
      `
      UPDATE projects SET
        name = $2,
        share_slug = $3,
        latest_successful_deployment_id = $4,
        share_visibility = $5,
        title = $6,
        description = $7,
        icon = $8,
        cover = $9,
        published_by = $10,
        updated_at = $11
      WHERE id = $1
      `,
      [
        record.projectId,
        record.name,
        record.shareSlug,
        record.latestSuccessfulDeploymentId,
        record.shareVisibility,
        record.title,
        record.description,
        record.icon,
        record.cover,
        record.publishedBy,
        record.updatedAt,
      ],
    );
  }

  async list(): Promise<PersistedProjectRecord[]> {
    const result = await query<ProjectRow>(
      `
      SELECT id, owner_id, name, share_slug, latest_successful_deployment_id,
             share_visibility, title, description, icon, cover, published_by,
             last_deployment_number, created_at, updated_at
      FROM projects
      `,
    );
    return result.rows.map(mapProject);
  }

  async findByOwnerAndName(
    ownerId: string,
    name: string,
  ): Promise<PersistedProjectRecord | undefined> {
    const result = await query<ProjectRow>(
      `
      SELECT id, owner_id, name, share_slug, latest_successful_deployment_id,
             share_visibility, title, description, icon, cover, published_by,
             last_deployment_number, created_at, updated_at
      FROM projects
      WHERE owner_id = $1 AND name = $2
      `,
      [ownerId, name],
    );
    return result.rows[0] ? mapProject(result.rows[0]) : undefined;
  }

  async allocateDeploymentNumber(projectId: string): Promise<number> {
    return withTransaction(async (client: PoolClient) => {
      const locked = await client.query<{ last_deployment_number: number }>(
        `SELECT last_deployment_number FROM projects WHERE id = $1 FOR UPDATE`,
        [projectId],
      );

      if (!locked.rows[0]) {
        throw new Error(`Project "${projectId}" does not exist.`);
      }

      const next = locked.rows[0].last_deployment_number + 1;
      await client.query(
        `UPDATE projects SET last_deployment_number = $2, updated_at = now() WHERE id = $1`,
        [projectId, next],
      );
      return next;
    });
  }

  async raiseDeploymentCounter(
    projectId: string,
    atLeast: number,
  ): Promise<void> {
    await query(
      `
      UPDATE projects
      SET last_deployment_number = GREATEST(last_deployment_number, $2),
          updated_at = now()
      WHERE id = $1
      `,
      [projectId, atLeast],
    );
  }

  async isShareSlugTaken(shareSlug: string): Promise<boolean> {
    const result = await query<{ exists: number }>(
      `SELECT 1 AS exists FROM projects WHERE share_slug = $1 LIMIT 1`,
      [shareSlug],
    );
    return result.rows.length > 0;
  }
}

export const projectRepository = new ProjectRepository();

function mapProject(row: ProjectRow): PersistedProjectRecord {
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
    lastDeploymentNumber: row.last_deployment_number,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
