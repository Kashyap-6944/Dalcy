import { randomUUID } from 'node:crypto';
import type { QueryResult, QueryResultRow } from 'pg';
import { query } from '../db/pool';
import { paginationMeta, ilikeContains } from '../admin/pagination';
import type { AdminListQuery, Paginated } from '../admin/admin.types';
import type {
  AdminUpgradeRequest,
  PublicUpgradeRequest,
  UpgradeRequestRecord,
  UpgradeRequestStatus,
} from './upgrade-request.types';

type Queryable = {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
};

type UpgradeRequestRow = {
  id: string;
  user_id: string;
  current_plan_id: string;
  requested_plan_id: string;
  status: UpgradeRequestStatus;
  created_at: Date;
  updated_at: Date;
  resolved_at: Date | null;
  resolved_by_user_id: string | null;
  resolution_note: string | null;
};

type AdminUpgradeRequestRow = UpgradeRequestRow & {
  user_email: string;
  user_name: string;
  current_plan_key: string;
  current_plan_name: string;
  requested_plan_key: string;
  requested_plan_name: string;
};

export class UpgradeRequestRepository {
  async getPendingForUser(
    userId: string,
    client?: Queryable,
  ): Promise<UpgradeRequestRecord | undefined> {
    const result = await exec(client).query<UpgradeRequestRow>(
      `
      SELECT *
      FROM upgrade_requests
      WHERE user_id = $1 AND status = 'PENDING'
      LIMIT 1
      `,
      [userId],
    );
    return result.rows[0] ? mapRecord(result.rows[0]) : undefined;
  }

  async listForUser(userId: string): Promise<PublicUpgradeRequest[]> {
    const result = await query<AdminUpgradeRequestRow>(
      `
      SELECT
        r.*,
        u.email AS user_email,
        u.name AS user_name,
        current_plan.key AS current_plan_key,
        current_plan.display_name AS current_plan_name,
        requested_plan.key AS requested_plan_key,
        requested_plan.display_name AS requested_plan_name
      FROM upgrade_requests r
      JOIN users u ON u.id = r.user_id
      JOIN plans current_plan ON current_plan.id = r.current_plan_id
      JOIN plans requested_plan ON requested_plan.id = r.requested_plan_id
      WHERE r.user_id = $1
      ORDER BY r.created_at DESC
      `,
      [userId],
    );
    return result.rows.map(toPublic);
  }

  async insertPending(
    input: {
      userId: string;
      currentPlanId: string;
      requestedPlanId: string;
    },
    client: Queryable,
  ): Promise<UpgradeRequestRecord> {
    const result = await client.query<UpgradeRequestRow>(
      `
      INSERT INTO upgrade_requests (
        id, user_id, current_plan_id, requested_plan_id, status
      ) VALUES ($1, $2, $3, $4, 'PENDING')
      RETURNING *
      `,
      [randomUUID(), input.userId, input.currentPlanId, input.requestedPlanId],
    );
    return mapRecord(result.rows[0]);
  }

  async lockById(
    requestId: string,
    client: Queryable,
  ): Promise<UpgradeRequestRecord | undefined> {
    const result = await client.query<UpgradeRequestRow>(
      `SELECT * FROM upgrade_requests WHERE id = $1 FOR UPDATE`,
      [requestId],
    );
    return result.rows[0] ? mapRecord(result.rows[0]) : undefined;
  }

  async resolve(
    input: {
      id: string;
      status: Exclude<UpgradeRequestStatus, 'PENDING'>;
      resolvedByUserId: string;
      resolutionNote: string | null;
    },
    client: Queryable,
  ): Promise<UpgradeRequestRecord | undefined> {
    const result = await client.query<UpgradeRequestRow>(
      `
      UPDATE upgrade_requests
      SET
        status = $2,
        resolved_at = now(),
        resolved_by_user_id = $3,
        resolution_note = $4,
        updated_at = now()
      WHERE id = $1 AND status = 'PENDING'
      RETURNING *
      `,
      [input.id, input.status, input.resolvedByUserId, input.resolutionNote],
    );
    return result.rows[0] ? mapRecord(result.rows[0]) : undefined;
  }

  async listAdmin(
    input: AdminListQuery & { status?: UpgradeRequestStatus },
  ): Promise<Paginated<AdminUpgradeRequest>> {
    const search = input.search ? ilikeContains(input.search) : null;
    const params: unknown[] = [
      search,
      input.status ?? null,
      input.pageSize,
      input.offset,
    ];
    const fromSql = `
      FROM upgrade_requests r
      JOIN users u ON u.id = r.user_id
      JOIN plans current_plan ON current_plan.id = r.current_plan_id
      JOIN plans requested_plan ON requested_plan.id = r.requested_plan_id
      WHERE ($1::text IS NULL OR u.email ILIKE '%' || $1 || '%' ESCAPE '\\')
        AND ($2::text IS NULL OR r.status = $2)
    `;

    const [countResult, listResult] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total ${fromSql}`,
        params.slice(0, 2),
      ),
      query<AdminUpgradeRequestRow>(
        `
        SELECT
          r.*,
          u.email AS user_email,
          u.name AS user_name,
          current_plan.key AS current_plan_key,
          current_plan.display_name AS current_plan_name,
          requested_plan.key AS requested_plan_key,
          requested_plan.display_name AS requested_plan_name
        ${fromSql}
        ORDER BY r.created_at DESC
        LIMIT $3 OFFSET $4
        `,
        params,
      ),
    ]);

    const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);
    return {
      items: listResult.rows.map(toAdmin),
      pagination: paginationMeta(input.page, input.pageSize, total),
    };
  }

  async getAdminById(
    requestId: string,
  ): Promise<AdminUpgradeRequest | undefined> {
    const result = await query<AdminUpgradeRequestRow>(
      `
      SELECT
        r.*,
        u.email AS user_email,
        u.name AS user_name,
        current_plan.key AS current_plan_key,
        current_plan.display_name AS current_plan_name,
        requested_plan.key AS requested_plan_key,
        requested_plan.display_name AS requested_plan_name
      FROM upgrade_requests r
      JOIN users u ON u.id = r.user_id
      JOIN plans current_plan ON current_plan.id = r.current_plan_id
      JOIN plans requested_plan ON requested_plan.id = r.requested_plan_id
      WHERE r.id = $1
      `,
      [requestId],
    );
    return result.rows[0] ? toAdmin(result.rows[0]) : undefined;
  }
}

export const upgradeRequestRepository = new UpgradeRequestRepository();

function exec(client: Queryable | undefined): Queryable {
  return client ?? {
    query: (text: string, params?: unknown[]) => query(text, params),
  };
}

function mapRecord(row: UpgradeRequestRow): UpgradeRequestRecord {
  return {
    id: row.id,
    userId: row.user_id,
    currentPlanId: row.current_plan_id,
    requestedPlanId: row.requested_plan_id,
    status: row.status,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
    resolvedAt: row.resolved_at?.toISOString() ?? null,
    resolvedByUserId: row.resolved_by_user_id,
    resolutionNote: row.resolution_note,
  };
}

function toPublic(row: AdminUpgradeRequestRow): PublicUpgradeRequest {
  return {
    id: row.id,
    status: row.status,
    currentPlan: {
      key: row.current_plan_key,
      displayName: row.current_plan_name,
    },
    requestedPlan: {
      key: row.requested_plan_key,
      displayName: row.requested_plan_name,
    },
    createdAt: row.created_at.toISOString(),
    resolvedAt: row.resolved_at?.toISOString() ?? null,
  };
}

function toAdmin(row: AdminUpgradeRequestRow): AdminUpgradeRequest {
  return {
    ...toPublic(row),
    user: {
      id: row.user_id,
      email: row.user_email,
      name: row.user_name,
    },
    resolutionNote: row.resolution_note,
    resolvedByUserId: row.resolved_by_user_id,
  };
}
