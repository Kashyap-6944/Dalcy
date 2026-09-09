import { query } from '../db/pool';
import { asUserRole, type UserRole } from '../identity/user.types';
import { buildPublicUrl } from '../services/project-registry.service';
import type { DeploymentStatus } from '../services/deployment-registry.service';
import { ilikeContains, paginationMeta } from './pagination';
import type {
  AdminDeploymentDetail,
  AdminDeploymentListItem,
  AdminDeploymentListQuery,
  AdminListQuery,
  AdminOverview,
  AdminProjectDetail,
  AdminProjectListItem,
  AdminRuntimeSummary,
  AdminUserListItem,
  AdminUserProject,
  Paginated,
} from './admin.types';

const FAILURE_SUMMARY_LIST = 280;
const FAILURE_SUMMARY_DETAIL = 2000;

type CountRow = { total: string };

export class AdminRepository {
  async getOverview(): Promise<AdminOverview> {
    const [users, byPlan, projects, deployments] = await Promise.all([
      query<CountRow>(`SELECT COUNT(*)::text AS total FROM users`),
      query<{ key: string; total: string }>(
        `
        SELECT p.key, COUNT(*)::text AS total
        FROM users u
        JOIN plans p ON p.id = u.plan_id
        GROUP BY p.key
        `,
      ),
      query<CountRow>(`SELECT COUNT(*)::text AS total FROM projects`),
      query<{ status: string; total: string }>(
        `
        SELECT status, COUNT(*)::text AS total
        FROM deployments
        GROUP BY status
        `,
      ),
    ]);

    const planCounts: Record<string, number> = {
      FREE: 0,
      BASIC: 0,
      PREMIUM: 0,
    };
    for (const row of byPlan.rows) {
      planCounts[row.key] = Number.parseInt(row.total, 10);
    }

    const statusCounts = new Map<string, number>();
    let deploymentTotal = 0;
    for (const row of deployments.rows) {
      const count = Number.parseInt(row.total, 10);
      statusCounts.set(row.status, count);
      deploymentTotal += count;
    }

    return {
      users: {
        total: Number.parseInt(users.rows[0]?.total ?? '0', 10),
        byPlan: planCounts,
      },
      projects: {
        total: Number.parseInt(projects.rows[0]?.total ?? '0', 10),
      },
      deployments: {
        total: deploymentTotal,
        running: statusCounts.get('RUNNING') ?? 0,
        failed: statusCounts.get('FAILED') ?? 0,
        stopped: statusCounts.get('STOPPED') ?? 0,
      },
    };
  }

  async listUsers(
    input: AdminListQuery,
  ): Promise<Paginated<AdminUserListItem>> {
    const search = input.search ? ilikeContains(input.search) : null;
    const params: unknown[] = [search, input.pageSize, input.offset];

    const fromSql = `
      FROM users u
      JOIN plans p ON p.id = u.plan_id
      LEFT JOIN (
        SELECT owner_id, COUNT(*)::int AS project_count
        FROM projects
        GROUP BY owner_id
      ) pc ON pc.owner_id = u.id
      LEFT JOIN (
        SELECT pr.owner_id, COALESCE(SUM(d.upload_size_bytes), 0)::bigint AS storage_bytes
        FROM projects pr
        JOIN deployments d ON d.project_id = pr.id
        GROUP BY pr.owner_id
      ) sc ON sc.owner_id = u.id
      WHERE ($1::text IS NULL OR u.email ILIKE '%' || $1 || '%' ESCAPE '\\')
    `;

    const [countResult, listResult] = await Promise.all([
      query<CountRow>(`SELECT COUNT(*)::text AS total ${fromSql}`, [search]),
      query<{
        id: string;
        email: string;
        name: string;
        role: string;
        plan_key: string;
        plan_display_name: string;
        project_count: number | null;
        storage_bytes: string | number | null;
        created_at: Date;
      }>(
        `
        SELECT
          u.id,
          u.email,
          u.name,
          u.role,
          p.key AS plan_key,
          p.display_name AS plan_display_name,
          COALESCE(pc.project_count, 0) AS project_count,
          COALESCE(sc.storage_bytes, 0) AS storage_bytes,
          u.created_at
        ${fromSql}
        ORDER BY u.created_at DESC
        LIMIT $2 OFFSET $3
        `,
        params,
      ),
    ]);

    const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);
    return {
      items: listResult.rows.map((row) => ({
        id: row.id,
        email: row.email,
        name: row.name,
        role: asUserRole(row.role),
        plan: {
          key: row.plan_key,
          displayName: row.plan_display_name,
        },
        projectCount: Number(row.project_count ?? 0),
        storageBytes: Number(row.storage_bytes ?? 0),
        createdAt: row.created_at.toISOString(),
      })),
      pagination: paginationMeta(input.page, input.pageSize, total),
    };
  }

  async getUserIdentity(userId: string): Promise<
    | {
        id: string;
        email: string;
        name: string;
        role: UserRole;
        status: string;
        createdAt: string;
      }
    | undefined
  > {
    const result = await query<{
      id: string;
      email: string;
      name: string;
      role: string;
      status: string;
      created_at: Date;
    }>(
      `
      SELECT id, email, name, role, status, created_at
      FROM users
      WHERE id = $1
      `,
      [userId],
    );
    const row = result.rows[0];
    if (!row) {
      return undefined;
    }
    return {
      id: row.id,
      email: row.email,
      name: row.name,
      role: asUserRole(row.role),
      status: row.status,
      createdAt: row.created_at.toISOString(),
    };
  }

  async listUserProjects(userId: string): Promise<AdminUserProject[]> {
    const result = await query<{
      id: string;
      name: string;
      share_slug: string;
      created_at: Date;
      latest_status: string | null;
      deployment_count: string;
    }>(
      `
      SELECT
        pr.id,
        pr.name,
        pr.share_slug,
        pr.created_at,
        latest.status AS latest_status,
        COALESCE(dc.deployment_count, 0)::text AS deployment_count
      FROM projects pr
      LEFT JOIN LATERAL (
        SELECT d.status
        FROM deployments d
        WHERE d.project_id = pr.id
        ORDER BY d.created_at DESC
        LIMIT 1
      ) latest ON true
      LEFT JOIN (
        SELECT project_id, COUNT(*)::int AS deployment_count
        FROM deployments
        GROUP BY project_id
      ) dc ON dc.project_id = pr.id
      WHERE pr.owner_id = $1
      ORDER BY pr.created_at DESC
      `,
      [userId],
    );

    return result.rows.map((row) => ({
      id: row.id,
      name: row.name,
      shareSlug: row.share_slug,
      publicUrl: buildPublicUrl(row.share_slug),
      latestStatus: (row.latest_status as DeploymentStatus | null) ?? null,
      deploymentCount: Number.parseInt(row.deployment_count, 10),
      createdAt: row.created_at.toISOString(),
    }));
  }

  async getUserDeploymentSummary(userId: string): Promise<{
    total: number;
    running: number;
    failed: number;
    stopped: number;
  }> {
    const result = await query<{ status: string; total: string }>(
      `
      SELECT d.status, COUNT(*)::text AS total
      FROM deployments d
      JOIN projects p ON p.id = d.project_id
      WHERE p.owner_id = $1
      GROUP BY d.status
      `,
      [userId],
    );

    const counts = new Map<string, number>();
    let total = 0;
    for (const row of result.rows) {
      const count = Number.parseInt(row.total, 10);
      counts.set(row.status, count);
      total += count;
    }

    return {
      total,
      running: counts.get('RUNNING') ?? 0,
      failed: counts.get('FAILED') ?? 0,
      stopped: counts.get('STOPPED') ?? 0,
    };
  }

  async listProjects(
    input: AdminListQuery,
  ): Promise<Paginated<AdminProjectListItem>> {
    const search = input.search ? ilikeContains(input.search) : null;
    const params: unknown[] = [search, input.pageSize, input.offset];

    const fromSql = `
      FROM projects pr
      JOIN users u ON u.id = pr.owner_id
      LEFT JOIN LATERAL (
        SELECT d.status, d.deployment_number
        FROM deployments d
        WHERE d.project_id = pr.id
        ORDER BY d.created_at DESC
        LIMIT 1
      ) latest ON true
      LEFT JOIN (
        SELECT project_id, COUNT(*)::int AS deployment_count
        FROM deployments
        GROUP BY project_id
      ) dc ON dc.project_id = pr.id
      WHERE ($1::text IS NULL OR pr.name ILIKE '%' || $1 || '%' ESCAPE '\\')
    `;

    const [countResult, listResult] = await Promise.all([
      query<CountRow>(`SELECT COUNT(*)::text AS total ${fromSql}`, [search]),
      query<{
        id: string;
        name: string;
        share_slug: string;
        created_at: Date;
        owner_id: string;
        owner_email: string;
        owner_name: string;
        latest_status: string | null;
        latest_deployment_number: number | null;
        deployment_count: number | null;
      }>(
        `
        SELECT
          pr.id,
          pr.name,
          pr.share_slug,
          pr.created_at,
          u.id AS owner_id,
          u.email AS owner_email,
          u.name AS owner_name,
          latest.status AS latest_status,
          latest.deployment_number AS latest_deployment_number,
          COALESCE(dc.deployment_count, 0) AS deployment_count
        ${fromSql}
        ORDER BY pr.created_at DESC
        LIMIT $2 OFFSET $3
        `,
        params,
      ),
    ]);

    const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);
    return {
      items: listResult.rows.map((row) => ({
        id: row.id,
        name: row.name,
        owner: {
          id: row.owner_id,
          email: row.owner_email,
          name: row.owner_name,
        },
        latestDeploymentNumber: row.latest_deployment_number,
        latestStatus: (row.latest_status as DeploymentStatus | null) ?? null,
        deploymentCount: Number(row.deployment_count ?? 0),
        publicUrl: buildPublicUrl(row.share_slug),
        createdAt: row.created_at.toISOString(),
      })),
      pagination: paginationMeta(input.page, input.pageSize, total),
    };
  }

  async getProjectDetail(
    projectId: string,
  ): Promise<AdminProjectDetail | undefined> {
    const result = await query<{
      id: string;
      name: string;
      share_slug: string;
      title: string | null;
      description: string | null;
      created_at: Date;
      updated_at: Date;
      latest_successful_deployment_id: string | null;
      owner_id: string;
      owner_email: string;
      owner_name: string;
      owner_role: string;
      latest_status: string | null;
      latest_deployment_number: number | null;
      deployment_count: string;
    }>(
      `
      SELECT
        pr.id,
        pr.name,
        pr.share_slug,
        pr.title,
        pr.description,
        pr.created_at,
        pr.updated_at,
        pr.latest_successful_deployment_id,
        u.id AS owner_id,
        u.email AS owner_email,
        u.name AS owner_name,
        u.role AS owner_role,
        latest.status AS latest_status,
        latest.deployment_number AS latest_deployment_number,
        COALESCE(dc.deployment_count, 0)::text AS deployment_count
      FROM projects pr
      JOIN users u ON u.id = pr.owner_id
      LEFT JOIN LATERAL (
        SELECT d.status, d.deployment_number
        FROM deployments d
        WHERE d.project_id = pr.id
        ORDER BY d.created_at DESC
        LIMIT 1
      ) latest ON true
      LEFT JOIN (
        SELECT project_id, COUNT(*)::int AS deployment_count
        FROM deployments
        GROUP BY project_id
      ) dc ON dc.project_id = pr.id
      WHERE pr.id = $1
      `,
      [projectId],
    );

    const row = result.rows[0];
    if (!row) {
      return undefined;
    }

    const history = await query<{
      id: string;
      deployment_number: number | null;
      status: string;
      created_at: Date;
      failure_stage: string | null;
      failure_message: string | null;
    }>(
      `
      SELECT
        d.id,
        d.deployment_number,
        d.status,
        d.created_at,
        fail.metadata ->> 'failedStage' AS failure_stage,
        fail.message AS failure_message
      FROM deployments d
      LEFT JOIN LATERAL (
        SELECT a.message, a.metadata
        FROM deployment_activities a
        WHERE a.deployment_id = d.id AND a.stage = 'FAILED'
        ORDER BY a.timestamp DESC
        LIMIT 1
      ) fail ON true
      WHERE d.project_id = $1
      ORDER BY d.created_at DESC
      LIMIT 25
      `,
      [projectId],
    );

    return {
      id: row.id,
      name: row.name,
      shareSlug: row.share_slug,
      publicUrl: buildPublicUrl(row.share_slug),
      title: row.title,
      description: row.description,
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      owner: {
        id: row.owner_id,
        email: row.owner_email,
        name: row.owner_name,
        role: asUserRole(row.owner_role),
      },
      latestSuccessfulDeploymentId: row.latest_successful_deployment_id,
      latestDeploymentNumber: row.latest_deployment_number,
      latestStatus: (row.latest_status as DeploymentStatus | null) ?? null,
      deploymentCount: Number.parseInt(row.deployment_count, 10),
      deployments: history.rows.map((item) => ({
        id: item.id,
        deploymentNumber: item.deployment_number,
        status: item.status as DeploymentStatus,
        createdAt: item.created_at.toISOString(),
        failureStage: item.failure_stage,
        failureSummary: truncate(item.failure_message, FAILURE_SUMMARY_LIST),
      })),
    };
  }

  async listDeployments(
    input: AdminDeploymentListQuery,
  ): Promise<Paginated<AdminDeploymentListItem>> {
    const search = input.search ? ilikeContains(input.search) : null;
    const params: unknown[] = [
      search,
      input.status ?? null,
      input.userId ?? null,
      input.projectId ?? null,
      input.planKey ?? null,
      input.pageSize,
      input.offset,
    ];

    const fromSql = `
      FROM deployments d
      LEFT JOIN projects pr ON pr.id = d.project_id
      LEFT JOIN users u ON u.id = pr.owner_id
      LEFT JOIN plans pl ON pl.id = u.plan_id
      LEFT JOIN LATERAL (
        SELECT a.message, a.metadata
        FROM deployment_activities a
        WHERE a.deployment_id = d.id AND a.stage = 'FAILED'
        ORDER BY a.timestamp DESC
        LIMIT 1
      ) fail ON true
      WHERE ($1::text IS NULL OR d.id ILIKE '%' || $1 || '%' ESCAPE '\\'
        OR pr.name ILIKE '%' || $1 || '%' ESCAPE '\\')
        AND ($2::text IS NULL OR d.status = $2)
        AND ($3::text IS NULL OR u.id::text = $3)
        AND ($4::text IS NULL OR pr.id::text = $4)
        AND ($5::text IS NULL OR pl.key = $5)
    `;

    const [countResult, listResult] = await Promise.all([
      query<CountRow>(`SELECT COUNT(*)::text AS total ${fromSql}`, params.slice(0, 5)),
      query<{
        id: string;
        project_id: string | null;
        application_name: string | null;
        deployment_number: number | null;
        owner_id: string | null;
        owner_email: string | null;
        owner_name: string | null;
        plan_key: string | null;
        status: string;
        upload_size_bytes: string | number;
        image_name: string | null;
        container_id: string | null;
        share_slug: string | null;
        created_at: Date;
        failure_stage: string | null;
        failure_message: string | null;
      }>(
        `
        SELECT
          d.id,
          d.project_id,
          COALESCE(d.application_name, pr.name) AS application_name,
          d.deployment_number,
          u.id AS owner_id,
          u.email AS owner_email,
          u.name AS owner_name,
          pl.key AS plan_key,
          d.status,
          d.upload_size_bytes,
          d.image_name,
          d.container_id,
          pr.share_slug,
          d.created_at,
          fail.metadata ->> 'failedStage' AS failure_stage,
          fail.message AS failure_message
        ${fromSql}
        ORDER BY d.created_at DESC
        LIMIT $6 OFFSET $7
        `,
        params,
      ),
    ]);

    const total = Number.parseInt(countResult.rows[0]?.total ?? '0', 10);
    return {
      items: listResult.rows.map((row) => ({
        id: row.id,
        projectId: row.project_id,
        applicationName: row.application_name,
        deploymentNumber: row.deployment_number,
        owner:
          row.owner_id && row.owner_email && row.owner_name
            ? {
                id: row.owner_id,
                email: row.owner_email,
                name: row.owner_name,
              }
            : null,
        planKey: row.plan_key,
        status: row.status as DeploymentStatus,
        uploadSizeBytes: Number(row.upload_size_bytes ?? 0),
        imageName: row.image_name,
        containerId: row.container_id,
        publicUrl: row.share_slug ? buildPublicUrl(row.share_slug) : null,
        createdAt: row.created_at.toISOString(),
        failureStage: row.failure_stage,
        failureSummary: truncate(row.failure_message, FAILURE_SUMMARY_LIST),
      })),
      pagination: paginationMeta(input.page, input.pageSize, total),
    };
  }

  async getDeploymentDetail(
    deploymentId: string,
  ): Promise<AdminDeploymentDetail | undefined> {
    const result = await query<{
      id: string;
      project_id: string | null;
      project_name: string | null;
      share_slug: string | null;
      owner_id: string | null;
      owner_email: string | null;
      owner_name: string | null;
      owner_role: string | null;
      deployment_number: number | null;
      application_name: string | null;
      status: string;
      upload_size_bytes: string | number;
      created_at: Date;
      updated_at: Date;
      started_at: Date | null;
      completed_at: Date | null;
      framework: string | null;
      runtime: string | null;
      image_name: string | null;
      image_id: string | null;
      container_id: string | null;
      container_name: string | null;
      host_port: number | null;
      runtime_snapshot: {
        baseImage?: string;
        startCommand?: string;
        exposedPort?: number;
        healthCheck?: string;
        environment?: Record<string, string>;
      } | null;
      failure_stage: string | null;
      failure_message: string | null;
    }>(
      `
      SELECT
        d.id,
        pr.id AS project_id,
        pr.name AS project_name,
        pr.share_slug,
        u.id AS owner_id,
        u.email AS owner_email,
        u.name AS owner_name,
        u.role AS owner_role,
        d.deployment_number,
        COALESCE(d.application_name, pr.name) AS application_name,
        d.status,
        d.upload_size_bytes,
        d.created_at,
        d.updated_at,
        d.started_at,
        d.completed_at,
        d.framework,
        d.runtime,
        d.image_name,
        d.image_id,
        d.container_id,
        d.container_name,
        d.host_port,
        d.runtime_snapshot,
        fail.metadata ->> 'failedStage' AS failure_stage,
        fail.message AS failure_message
      FROM deployments d
      LEFT JOIN projects pr ON pr.id = d.project_id
      LEFT JOIN users u ON u.id = pr.owner_id
      LEFT JOIN LATERAL (
        SELECT a.message, a.metadata
        FROM deployment_activities a
        WHERE a.deployment_id = d.id AND a.stage = 'FAILED'
        ORDER BY a.timestamp DESC
        LIMIT 1
      ) fail ON true
      WHERE d.id = $1
      `,
      [deploymentId],
    );

    const row = result.rows[0];
    if (!row) {
      return undefined;
    }

    return {
      id: row.id,
      project:
        row.project_id && row.project_name && row.share_slug
          ? {
              id: row.project_id,
              name: row.project_name,
              shareSlug: row.share_slug,
              publicUrl: buildPublicUrl(row.share_slug),
            }
          : null,
      owner:
        row.owner_id && row.owner_email && row.owner_name
          ? {
              id: row.owner_id,
              email: row.owner_email,
              name: row.owner_name,
              role: asUserRole(row.owner_role ?? 'USER'),
            }
          : null,
      deploymentNumber: row.deployment_number,
      applicationName: row.application_name,
      status: row.status as DeploymentStatus,
      uploadSizeBytes: Number(row.upload_size_bytes ?? 0),
      createdAt: row.created_at.toISOString(),
      updatedAt: row.updated_at.toISOString(),
      startedAt: row.started_at?.toISOString() ?? null,
      completedAt: row.completed_at?.toISOString() ?? null,
      runtime: toRuntimeSummary(row),
      failureStage: row.failure_stage,
      failureSummary: truncate(row.failure_message, FAILURE_SUMMARY_DETAIL),
    };
  }
}

export const adminRepository = new AdminRepository();

function toRuntimeSummary(row: {
  framework: string | null;
  runtime: string | null;
  image_name: string | null;
  image_id: string | null;
  container_id: string | null;
  container_name: string | null;
  host_port: number | null;
  runtime_snapshot: {
    baseImage?: string;
    startCommand?: string;
    exposedPort?: number;
    healthCheck?: string;
    environment?: Record<string, string>;
  } | null;
}): AdminRuntimeSummary {
  const snapshot = row.runtime_snapshot;
  return {
    framework: row.framework,
    runtime: row.runtime,
    imageName: row.image_name,
    imageId: row.image_id,
    containerId: row.container_id,
    containerName: row.container_name,
    hostPort: row.host_port,
    baseImage: snapshot?.baseImage ?? null,
    startCommand: snapshot?.startCommand ?? null,
    exposedPort: snapshot?.exposedPort ?? null,
    healthCheck: snapshot?.healthCheck ?? null,
  };
}

function truncate(value: string | null, max: number): string | null {
  if (!value) {
    return null;
  }
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, max - 1)}…`;
}
