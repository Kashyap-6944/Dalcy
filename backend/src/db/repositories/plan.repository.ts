import type { QueryResult, QueryResultRow } from 'pg';
import { query } from '../pool';
import { PLAN_CATALOG, type PlanCatalogEntry } from '../../plans/plan.catalog';
import type { PlanRecord, UserUsage } from '../../plans/plan.types';

type PlanRow = {
  id: string;
  key: string;
  display_name: string;
  max_projects: number;
  max_total_storage_bytes: string | number;
  max_upload_bytes: string | number;
  created_at: Date;
  updated_at: Date;
};

type Queryable = {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
};

export class PlanRepository {
  async seedCatalog(
    entries: readonly PlanCatalogEntry[] = PLAN_CATALOG,
  ): Promise<void> {
    for (const entry of entries) {
      await query(
        `
        INSERT INTO plans (
          id, key, display_name, max_projects,
          max_total_storage_bytes, max_upload_bytes, created_at, updated_at
        ) VALUES ($1, $2, $3, $4, $5, $6, now(), now())
        ON CONFLICT (id) DO UPDATE SET
          key = EXCLUDED.key,
          display_name = EXCLUDED.display_name,
          max_projects = EXCLUDED.max_projects,
          max_total_storage_bytes = EXCLUDED.max_total_storage_bytes,
          max_upload_bytes = EXCLUDED.max_upload_bytes,
          updated_at = now()
        `,
        [
          entry.id,
          entry.key,
          entry.displayName,
          entry.maxProjects,
          entry.maxTotalStorageBytes,
          entry.maxUploadBytes,
        ],
      );
    }
  }

  async getById(
    planId: string,
    client?: Queryable,
  ): Promise<PlanRecord | undefined> {
    const result = await exec(client).query<PlanRow>(
      `
      SELECT id, key, display_name, max_projects, max_total_storage_bytes,
             max_upload_bytes, created_at, updated_at
      FROM plans
      WHERE id = $1
      `,
      [planId],
    );
    return result.rows[0] ? mapPlan(result.rows[0]) : undefined;
  }

  async listPublic(): Promise<PlanRecord[]> {
    const keys = PLAN_CATALOG.map((entry) => entry.key);
    const result = await query<PlanRow>(
      `
      SELECT id, key, display_name, max_projects, max_total_storage_bytes,
             max_upload_bytes, created_at, updated_at
      FROM plans
      WHERE key = ANY($1::text[])
      ORDER BY max_projects ASC
      `,
      [keys],
    );
    return result.rows.map(mapPlan);
  }

  async getByKey(key: string): Promise<PlanRecord | undefined> {
    const result = await query<PlanRow>(
      `
      SELECT id, key, display_name, max_projects, max_total_storage_bytes,
             max_upload_bytes, created_at, updated_at
      FROM plans
      WHERE key = $1
      `,
      [key],
    );
    return result.rows[0] ? mapPlan(result.rows[0]) : undefined;
  }

  async getForUser(
    userId: string,
    client?: Queryable,
  ): Promise<PlanRecord | undefined> {
    const result = await exec(client).query<PlanRow>(
      `
      SELECT p.id, p.key, p.display_name, p.max_projects, p.max_total_storage_bytes,
             p.max_upload_bytes, p.created_at, p.updated_at
      FROM users u
      JOIN plans p ON p.id = u.plan_id
      WHERE u.id = $1
      `,
      [userId],
    );
    return result.rows[0] ? mapPlan(result.rows[0]) : undefined;
  }

  async getUsage(userId: string, client?: Queryable): Promise<UserUsage> {
    const projects = await exec(client).query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM projects WHERE owner_id = $1`,
      [userId],
    );
    const storage = await exec(client).query<{ total: string }>(
      `
      SELECT COALESCE(SUM(d.upload_size_bytes), 0)::text AS total
      FROM deployments d
      INNER JOIN projects p ON p.id = d.project_id
      WHERE p.owner_id = $1
      `,
      [userId],
    );

    return {
      projectCount: Number.parseInt(projects.rows[0]?.count ?? '0', 10),
      storageBytes: Number.parseInt(storage.rows[0]?.total ?? '0', 10),
    };
  }

  async updateUserPlan(
    userId: string,
    planId: string,
    client?: Queryable,
  ): Promise<void> {
    await exec(client).query(
      `UPDATE users SET plan_id = $2, updated_at = now() WHERE id = $1`,
      [userId, planId],
    );
  }
}

export const planRepository = new PlanRepository();

function exec(client: Queryable | undefined): Queryable {
  return client ?? {
    query: (text: string, params?: unknown[]) => query(text, params),
  };
}

function mapPlan(row: PlanRow): PlanRecord {
  return {
    id: row.id,
    key: row.key,
    displayName: row.display_name,
    maxProjects: row.max_projects,
    maxTotalStorageBytes: Number(row.max_total_storage_bytes),
    maxUploadBytes: Number(row.max_upload_bytes),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
