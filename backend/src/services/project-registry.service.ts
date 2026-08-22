/**
 * Project registry service.
 *
 * Projects are the long-lived primary domain entity; deployments are
 * immutable execution records. Permanent share links + publish metadata
 * belong to the project — the Share Page is the project's public identity.
 *
 * Future: analytics, comments, feedback, custom domains, and password
 * protection attach here without touching deployment records.
 */
import { randomUUID } from 'node:crypto';
import { env } from '../config/env';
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
  /** Unique application name (validated by the naming service). */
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

  /**
   * Returns the project owning `name`, creating it on first publish.
   * Assigns a permanent shareSlug once; subsequent publishes keep it.
   */
  ensureProject(name: string): ProjectRecord {
    const existing = this.findByName(name);

    if (existing) {
      existing.updatedAt = new Date().toISOString();
      return cloneProject(existing);
    }

    const now = new Date().toISOString();
    const record: ProjectRecord = {
      projectId: randomUUID(),
      name,
      shareSlug: this.allocateShareSlug(name),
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

    this.projects.set(record.projectId, record);
    return cloneProject(record);
  }

  /**
   * Applies publish metadata from publy.json (or dashboard).
   * Only defined (non-undefined) patch keys are written; null clears a field.
   */
  updateMetadata(
    projectId: string,
    patch: ProjectMetadataPatch,
  ): ProjectRecord | undefined {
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
    return cloneProject(record);
  }

  /**
   * Points the permanent share at a newly successful deployment.
   * No-op when the project is missing — never creates a new share URL.
   */
  setLatestSuccessfulDeployment(
    projectId: string,
    deploymentId: string,
  ): ProjectRecord | undefined {
    const record = this.projects.get(projectId);

    if (!record) {
      return undefined;
    }

    record.latestSuccessfulDeploymentId = deploymentId;
    record.updatedAt = new Date().toISOString();
    return cloneProject(record);
  }

  /**
   * Allocates the next deployment number for a project. Seeded from existing
   * deployment records so adopted containers keep their history position.
   */
  nextDeploymentNumber(projectId: string): number {
    const highestExisting = this.listDeployments(projectId)
      .map((deployment) => deployment.deploymentNumber ?? 0)
      .reduce((max, value) => Math.max(max, value), 0);
    const next =
      Math.max(this.deploymentCounters.get(projectId) ?? 0, highestExisting) + 1;

    this.deploymentCounters.set(projectId, next);
    return next;
  }

  get(projectId: string): ProjectView | undefined {
    const record = this.projects.get(projectId);
    return record ? this.toView(record) : undefined;
  }

  getByName(name: string): ProjectView | undefined {
    const record = this.findByName(name);
    return record ? this.toView(record) : undefined;
  }

  getByShareSlug(shareSlug: string): ProjectView | undefined {
    const normalized = shareSlug.trim().toLowerCase();
    const record = [...this.projects.values()].find(
      (project) => project.shareSlug === normalized,
    );
    return record ? this.toView(record) : undefined;
  }

  /** All projects, most recently updated first. */
  list(): ProjectView[] {
    return [...this.projects.values()]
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

  private allocateShareSlug(name: string): string {
    const base = name.trim().toLowerCase();
    if (!this.isShareSlugTaken(base)) {
      return base;
    }

    let suffix = 2;
    while (this.isShareSlugTaken(`${base}-${suffix}`)) {
      suffix += 1;
    }
    return `${base}-${suffix}`;
  }

  private isShareSlugTaken(shareSlug: string): boolean {
    return [...this.projects.values()].some(
      (project) => project.shareSlug === shareSlug,
    );
  }

  private findByName(name: string): ProjectRecord | undefined {
    return [...this.projects.values()].find((record) => record.name === name);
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

/** Canonical browser URL — Publy edge, not a Docker port. */
export function buildPublicUrl(shareSlug: string): string {
  return `${env.publicAppBaseUrl}/p/${shareSlug}`;
}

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

/** Shared singleton used by upload, project API, orchestrator, and reconciler. */
export const projectRegistry = new ProjectRegistryService();
