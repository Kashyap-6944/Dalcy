/**
 * Project registry service.
 *
 * Projects are the long-lived primary domain entity; deployments are
 * immutable execution records. Permanent share links + publish metadata
 * belong to the project — the Share Page is the project's public identity.
 *
 * Storage is PostgreSQL when DATABASE_URL is set; an in-memory cache keeps
 * request-path reads synchronous for the public proxy.
 */
import { randomUUID } from 'node:crypto';
import { isPersistenceEnabled } from '../db/pool';
import { buildPublicUrl } from '../config/public-url';
import { projectRepository } from '../db/repositories/project.repository';
import {
  deploymentRegistry,
  type DeploymentRegistryRecord,
  type DeploymentStatus,
} from './deployment-registry.service';

/** Optional publish presentation — seeded from publy.json, editable in dashboard. */
export type ProjectPublishMetadata = {
  title: string | null;
  description: string | null;
  icon: string | null;
  cover: string | null;
  /** Shown as "Published by" on the Share Page. */
  publishedBy: string | null;
};

/** Long-lived project identity + permanent share surface. */
export type ProjectRecord = {
  projectId: string;
  /** Owning user. Required; one owner per project. */
  ownerId: string;
  /** Unique application name within an owner (validated by the naming service). */
  name: string;
  /**
   * Permanent public path segment for /p/{shareSlug}.
   * Stable for the life of the project — never regenerated on redeploy.
   */
  shareSlug: string;
  /**
   * Deployment currently served by the public share link.
   * Updated only when a deployment succeeds; failures never replace it.
   */
  latestSuccessfulDeploymentId: string | null;
  /**
   * Reserved for future access control: 'public' | 'private' | 'password'.
   * Always public in this milestone.
   */
  shareVisibility: 'public';
  title: string | null;
  description: string | null;
  icon: string | null;
  cover: string | null;
  publishedBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type ProjectMetadataPatch = Partial<ProjectPublishMetadata>;

/** Read model returned by the API: identity + share + derived latest facts. */
export type ProjectView = ProjectRecord & {
  /**
   * Canonical public URL through Publy's reverse proxy
   * (e.g. http://localhost:3000/p/billing). Never a Docker host port.
   */
  publicUrl: string;
  /** @deprecated Alias of publicUrl — kept for existing clients. */
  shareUrl: string;
  /** title ?? name — ready for Share Page / OG. */
  displayTitle: string;
  /** description or the product fallback copy. */
  displayDescription: string;
  /** Framework of the live (or latest) deployment, when known. */
  framework: string | null;
  latestDeploymentId: string | null;
  latestDeploymentNumber: number | null;
  latestStatus: DeploymentStatus | null;
  deploymentCount: number;
};

const DEFAULT_DESCRIPTION = 'No description provided.';

export class ProjectRegistryService {
  private readonly projects = new Map<string, ProjectRecord>();
  /** Monotonic per-project counters so deployment numbers are never reused. */
  private readonly deploymentCounters = new Map<string, number>();

  hydrate(records: ProjectRecord[], counters: Map<string, number>): void {
    this.projects.clear();
    this.deploymentCounters.clear();
    for (const record of records) {
      this.projects.set(record.projectId, cloneProject(record));
    }
    for (const [projectId, value] of counters) {
      this.deploymentCounters.set(projectId, value);
    }
  }

  /**
   * Returns the project owning `name` for this user, creating it on first publish.
   * Assigns a permanent shareSlug once; subsequent publishes keep it.
   */
  async ensureProject(name: string, ownerId: string): Promise<ProjectRecord> {
    const existing = this.findByOwnerAndName(ownerId, name);

    if (existing) {
      existing.updatedAt = new Date().toISOString();
      await this.persist(existing);
      return cloneProject(existing);
    }

    const now = new Date().toISOString();
    const record: ProjectRecord = {
      projectId: randomUUID(),
      ownerId,
      name,
      shareSlug: await this.allocateShareSlug(name),
      latestSuccessfulDeploymentId: null,
      shareVisibility: 'public',
      title: null,
      description: null,
      icon: null,
      cover: null,
      publishedBy: null,
      createdAt: now,
      updatedAt: now,
    };

    try {
      if (isPersistenceEnabled()) {
        await projectRepository.insert(record);
      }
    } catch (error) {
      if (isUniqueViolation(error)) {
        const raced = isPersistenceEnabled()
          ? await projectRepository.findByOwnerAndName(ownerId, name)
          : undefined;
        if (raced) {
          this.projects.set(raced.projectId, cloneProject(raced));
          this.deploymentCounters.set(raced.projectId, raced.lastDeploymentNumber);
          return cloneProject(raced);
        }
      }
      throw error;
    }

    this.projects.set(record.projectId, record);
    return cloneProject(record);
  }

  /** Adopt a project already written by a quota reservation. Does not persist. */
  remember(record: ProjectRecord, lastDeploymentNumber = 0): void {
    if (!this.projects.has(record.projectId)) {
      this.projects.set(record.projectId, cloneProject(record));
      if (!this.deploymentCounters.has(record.projectId)) {
        this.deploymentCounters.set(record.projectId, lastDeploymentNumber);
      }
    }
  }

  /**
   * Applies publish metadata from publy.json (or dashboard).
   * Only defined (non-undefined) patch keys are written; null clears a field.
   */
  async updateMetadata(
    projectId: string,
    patch: ProjectMetadataPatch,
  ): Promise<ProjectRecord | undefined> {
    const record = this.projects.get(projectId);

    if (!record) {
      return undefined;
    }

    if (patch.title !== undefined) {
      record.title = normalizeText(patch.title, 120);
    }
    if (patch.description !== undefined) {
      record.description = normalizeText(patch.description, 500);
    }
    if (patch.icon !== undefined) {
      record.icon = normalizeAssetRef(patch.icon);
    }
    if (patch.cover !== undefined) {
      record.cover = normalizeAssetRef(patch.cover);
    }
    if (patch.publishedBy !== undefined) {
      record.publishedBy = normalizeText(patch.publishedBy, 80);
    }

    record.updatedAt = new Date().toISOString();
    await this.persist(record);
    return cloneProject(record);
  }

  /**
   * Points the permanent share at a newly successful deployment.
   * No-op when the project is missing — never creates a new share URL.
   */
  async setLatestSuccessfulDeployment(
    projectId: string,
    deploymentId: string,
  ): Promise<ProjectRecord | undefined> {
    const record = this.projects.get(projectId);

    if (!record) {
      return undefined;
    }

    record.latestSuccessfulDeploymentId = deploymentId;
    record.updatedAt = new Date().toISOString();
    await this.persist(record);
    return cloneProject(record);
  }

  /**
   * Allocates the next deployment number for a project. Seeded from existing
   * deployment records so adopted containers keep their history position.
   * When PostgreSQL is enabled, numbering is transactional (SELECT FOR UPDATE).
   */
  async nextDeploymentNumber(projectId: string): Promise<number> {
    if (isPersistenceEnabled()) {
      const next = await projectRepository.allocateDeploymentNumber(projectId);
      this.deploymentCounters.set(projectId, next);
      return next;
    }

    const highestExisting = this.listDeployments(projectId)
      .map((deployment) => deployment.deploymentNumber ?? 0)
      .reduce((max, value) => Math.max(max, value), 0);
    const next =
      Math.max(this.deploymentCounters.get(projectId) ?? 0, highestExisting) + 1;

    this.deploymentCounters.set(projectId, next);
    return next;
  }

  /** Raise the stored counter when adopting a labelled historical number. */
  async noteDeploymentNumber(
    projectId: string,
    deploymentNumber: number,
  ): Promise<void> {
    const current = this.deploymentCounters.get(projectId) ?? 0;
    if (deploymentNumber > current) {
      this.deploymentCounters.set(projectId, deploymentNumber);
    }

    if (isPersistenceEnabled()) {
      await projectRepository.raiseDeploymentCounter(projectId, deploymentNumber);
    }
  }

  get(projectId: string): ProjectView | undefined {
    const record = this.projects.get(projectId);
    return record ? this.toView(record) : undefined;
  }

  getForUser(projectId: string, ownerId: string): ProjectView | undefined {
    const record = this.projects.get(projectId);
    if (!record || record.ownerId !== ownerId) {
      return undefined;
    }
    return this.toView(record);
  }

  getByName(name: string, ownerId?: string): ProjectView | undefined {
    const record = ownerId
      ? this.findByOwnerAndName(ownerId, name)
      : [...this.projects.values()].find((project) => project.name === name);
    return record ? this.toView(record) : undefined;
  }

  getByShareSlug(shareSlug: string): ProjectView | undefined {
    const normalized = shareSlug.trim().toLowerCase();
    const record = [...this.projects.values()].find(
      (project) => project.shareSlug === normalized,
    );
    return record ? this.toView(record) : undefined;
  }

  /** Projects owned by `ownerId`, most recently updated first. */
  listForUser(ownerId: string): ProjectView[] {
    return [...this.projects.values()]
      .filter((record) => record.ownerId === ownerId)
      .map((record) => this.toView(record))
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  /** Deployment history for a project, newest deployment number first. */
  listDeployments(projectId: string): DeploymentRegistryRecord[] {
    return deploymentRegistry
      .list()
      .filter((deployment) => deployment.projectId === projectId)
      .sort((left, right) => {
        const byNumber =
          (right.deploymentNumber ?? 0) - (left.deploymentNumber ?? 0);
        return byNumber !== 0
          ? byNumber
          : right.updatedAt.localeCompare(left.updatedAt);
      });
  }

  /** Deployment currently served by the public share, if any. */
  getLatestSuccessfulDeployment(
    projectId: string,
  ): DeploymentRegistryRecord | undefined {
    const record = this.projects.get(projectId);
    if (!record?.latestSuccessfulDeploymentId) {
      return undefined;
    }

    return deploymentRegistry.get(record.latestSuccessfulDeploymentId);
  }

  private async persist(record: ProjectRecord): Promise<void> {
    if (isPersistenceEnabled()) {
      await projectRepository.update(record);
    }
  }

  private async allocateShareSlug(name: string): Promise<string> {
    const base = name.trim().toLowerCase();
    if (!(await this.isShareSlugTaken(base))) {
      return base;
    }

    let suffix = 2;
    while (await this.isShareSlugTaken(`${base}-${suffix}`)) {
      suffix += 1;
    }
    return `${base}-${suffix}`;
  }

  private async isShareSlugTaken(shareSlug: string): Promise<boolean> {
    if ([...this.projects.values()].some((project) => project.shareSlug === shareSlug)) {
      return true;
    }

    if (isPersistenceEnabled()) {
      return projectRepository.isShareSlugTaken(shareSlug);
    }

    return false;
  }

  private findByOwnerAndName(
    ownerId: string,
    name: string,
  ): ProjectRecord | undefined {
    return [...this.projects.values()].find(
      (record) => record.ownerId === ownerId && record.name === name,
    );
  }

  private toView(record: ProjectRecord): ProjectView {
    const deployments = this.listDeployments(record.projectId);
    const latest = deployments[0];
    const live =
      this.getLatestSuccessfulDeployment(record.projectId) ?? latest;
    const latestUpdatedAt = deployments
      .map((deployment) => deployment.updatedAt)
      .reduce((max, value) => (value > max ? value : max), record.updatedAt);

    const publicUrl = buildPublicUrl(record.shareSlug);

    return {
      ...cloneProject(record),
      publicUrl,
      shareUrl: publicUrl,
      displayTitle: record.title?.trim() || record.name,
      displayDescription: record.description?.trim() || DEFAULT_DESCRIPTION,
      framework: live?.framework ?? null,
      updatedAt: latestUpdatedAt,
      latestDeploymentId: latest?.deploymentId ?? null,
      latestDeploymentNumber: latest?.deploymentNumber ?? null,
      latestStatus: latest?.status ?? null,
      deploymentCount: deployments.length,
    };
  }
}

export { buildPublicUrl } from '../config/public-url';

/** @deprecated Use buildPublicUrl. */
export function buildShareUrl(shareSlug: string): string {
  return buildPublicUrl(shareSlug);
}

function normalizeText(
  value: string | null,
  maxLength: number,
): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function normalizeAssetRef(value: string | null): string | null {
  if (value === null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  // Reject path traversal; allow http(s) URLs or simple relative paths.
  if (trimmed.includes('..') || trimmed.includes('\\')) {
    return null;
  }
  return trimmed.slice(0, 260);
}

function cloneProject(record: ProjectRecord): ProjectRecord {
  return { ...record };
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code: string }).code === '23505'
  );
}

/** Shared singleton used by upload, project API, orchestrator, and reconciler. */
export const projectRegistry = new ProjectRegistryService();
