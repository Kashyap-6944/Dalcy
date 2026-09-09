import { randomUUID } from 'node:crypto';
import type { QueryResult, QueryResultRow } from 'pg';
import { query } from '../db/pool';
import { ilikeContains, paginationMeta } from './pagination';
import type { AdminListQuery, Paginated } from './admin.types';
import type { AdminAuditInsert, AdminAuditLogRecord } from './audit.types';

type Queryable = {
  query<T extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
};

type AuditRow = {
  id: string;
  admin_user_id: string;
  admin_email: string;
  admin_name: string;
  action: AdminAuditLogRecord['action'];
  target_type: AdminAuditLogRecord['targetType'];
  target_id: string;
  before_state: Record<string, unknown> | null;
  after_state: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  created_at: Date;
};

export class AuditRepository {
  async insert(input: AdminAuditInsert, client?: Queryable): Promise<void> {
    await exec(client).query(
      `
      INSERT INTO admin_audit_logs (
        id, admin_user_id, action, target_type, target_id,
        before_state, after_state, metadata
      ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8::jsonb)
      `,
      [
        randomUUID(),
        input.adminUserId,
        input.action,
        input.targetType,
        input.targetId,
        JSON.stringify(input.beforeState ?? null),
        JSON.stringify(input.afterState ?? null),
        JSON.stringify(input.metadata ?? {}),
      ],
    );
  }

  async list(
    input: AdminListQuery,
  ): Promise<Paginated<AdminAuditLogRecord>> {
    const search = input.search ? ilikeContains(input.search) : null;
    const params: unknown[] = [search, input.pageSize, input.offset];
    const fromSql = `
      FROM admin_audit_logs a
      JOIN users u ON u.id = a.admin_user_id
      WHERE (
        $1::text IS NULL
        OR a.action ILIKE '%' || $1 || '%' ESCAPE '\\'
        OR a.target_id ILIKE '%' || $1 || '%' ESCAPE '\\'
        OR u.email ILIKE '%' || $1 || '%' ESCAPE '\\'
      )
    `;

    const [countResult, listResult] = await Promise.all([
      query<{ total: string }>(
        `SELECT COUNT(*)::text AS total ${fromSql}`,
        [search],
      ),
      query<AuditRow>(
        `
        SELECT
          a.id,
          a.admin_user_id,
          u.email AS admin_email,
          u.name AS admin_name,
          a.action,
          a.target_type,
          a.target_id,
          a.before_state,
          a.after_state,
          a.metadata,
          a.created_at
        ${fromSql}
        ORDER BY a.created_at DESC
        LIMIT $2 OFFSET $3
        `,
        params,
      ),
    ]);

    const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);
    return {
      items: listResult.rows.map((row) => ({
        id: row.id,
        createdAt: row.created_at.toISOString(),
        admin: {
          id: row.admin_user_id,
          email: row.admin_email,
          name: row.admin_name,
        },
        action: row.action,
        targetType: row.target_type,
        targetId: row.target_id,
        beforeState: row.before_state,
        afterState: row.after_state,
        metadata: row.metadata ?? {},
      })),
      pagination: paginationMeta(input.page, input.pageSize, total),
    };
  }
}

export const auditRepository = new AuditRepository();

function exec(client: Queryable | undefined): Queryable {
  return client ?? {
    query: (text: string, params?: unknown[]) => query(text, params),
  };
}
