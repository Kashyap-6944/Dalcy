/**
 * Deployment registry service.
 *
 * Stores deployment lifecycle metadata. PostgreSQL is the durable source of
 * truth when DATABASE_URL is set; an in-memory cache preserves the existing
 * synchronous read API used by the public proxy.
 */
import type {
  ProjectFramework,
  ProjectRuntime,
} from './project-analyzer.service';
import { isPersistenceEnabled } from '../db/pool';
import { deploymentRepository } from '../db/repositories/deployment.repository';
import { deploymentLog } from './deployment-log.service';

export type DeploymentStatus =
  | 'UPLOADED'
  | 'ANALYZED'
  | 'PLANNED'
  | 'BUILDING'
  | 'RUNNING'
  | 'STOPPED'
  | 'FAILED'
  | 'DELETED';

/** Immutable runtime configuration captured when a deployment is planned. */
export type DeploymentRuntimeSnapshot = {
  baseImage: string;
  installCommand: string;
  buildCommand: string;
  startCommand: string;
  exposedPort: number;
  healthCheck: string;
  packageManager?: string;
  packageManagerVersion?: string | null;
  packageManagerProvisioning?: string;
  /** docker run --memory for this app (not host inventory). */
  memoryLimit?: string;
  /** docker run --cpus for this app. */
  cpuLimit?: string;
  environment: Record<string, string>;
};

export type DeploymentRegistryRecord = {
  deploymentId: string;
  /** Owning project. Null only for legacy records without a resolved name. */
  projectId: string | null;
  /** Immutable, monotonically increasing number within the project. */
  deploymentNumber: number | null;
  applicationName: string | null;
  status: DeploymentStatus;
  framework: ProjectFramework | null;
  runtime: ProjectRuntime | null;
  imageName: string | null;
  imageId: string | null;
  containerId: string | null;
  containerName: string | null;
  hostPort: number | null;
  url: string | null;
  runtimeSnapshot: DeploymentRuntimeSnapshot | null;
  /** Immutable uploaded archive size. Counts toward user storage while the row exists. */
  uploadSizeBytes: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateDeploymentInput = {
  deploymentId: string;
  projectId?: string | null;
  deploymentNumber?: number | null;
  applicationName?: string | null;
  status?: DeploymentStatus;
  runtimeSnapshot?: DeploymentRuntimeSnapshot | null;
  uploadSizeBytes?: number;
};

export type DeploymentUpdate = Partial<
  Omit<DeploymentRegistryRecord, 'deploymentId' | 'createdAt' | 'updatedAt'>
>;

export class DeploymentRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeploymentRegistryError';
  }
}

export class DeploymentRegistryService {
  private readonly deployments = new Map<string, DeploymentRegistryRecord>();

  hydrate(records: DeploymentRegistryRecord[]): void {
    this.deployments.clear();
    for (const record of records) {
      this.deployments.set(record.deploymentId, cloneRecord(record));
    }
  }

  async create(input: CreateDeploymentInput): Promise<DeploymentRegistryRecord> {
    const existing = this.deployments.get(input.deploymentId);

    if (existing) {
      return cloneRecord(existing);
    }

    const now = new Date().toISOString();
    const record: DeploymentRegistryRecord = {
      deploymentId: input.deploymentId,
      projectId: input.projectId ?? null,
      deploymentNumber: input.deploymentNumber ?? null,
      applicationName: input.applicationName ?? null,
      status: input.status ?? 'UPLOADED',
      framework: null,
      runtime: null,
      imageName: null,
      imageId: null,
      containerId: null,
      containerName: null,
      hostPort: null,
      url: null,
      runtimeSnapshot: input.runtimeSnapshot ?? null,
      uploadSizeBytes: input.uploadSizeBytes ?? 0,
      startedAt: null,
      completedAt: null,
      createdAt: now,
      updatedAt: now,
    };

    this.deployments.set(record.deploymentId, record);
    await this.persist(record);
    writeStatusLog(record.deploymentId, record.status, 'Registry record created');
    return cloneRecord(record);
  }

  /** Adopt a row already written by a quota reservation. Does not persist. */
  remember(record: DeploymentRegistryRecord): void {
    if (!this.deployments.has(record.deploymentId)) {
      this.deployments.set(record.deploymentId, cloneRecord(record));
    }
  }

  async update(
    deploymentId: string,
    update: DeploymentUpdate,
  ): Promise<DeploymentRegistryRecord> {
    const existing = this.deployments.get(deploymentId);

    if (!existing) {
      throw new DeploymentRegistryError(
        `Deployment "${deploymentId}" does not exist in the registry.`,
      );
    }

    const record: DeploymentRegistryRecord = {
      ...existing,
      ...update,
      deploymentId,
      createdAt: existing.createdAt,
      updatedAt: new Date().toISOString(),
    };

    this.deployments.set(deploymentId, record);
    await this.persist(record);
    writeStatusLog(deploymentId, record.status, 'Registry updated');
    return cloneRecord(record);
  }

  get(deploymentId: string): DeploymentRegistryRecord | undefined {
    const record = this.deployments.get(deploymentId);
    return record ? cloneRecord(record) : undefined;
  }

  list(): DeploymentRegistryRecord[] {
    return [...this.deployments.values()]
      .map(cloneRecord)
      .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  }

  async delete(deploymentId: string): Promise<boolean> {
    const existed = this.deployments.delete(deploymentId);

    if (existed && isPersistenceEnabled()) {
      await deploymentRepository.delete(deploymentId);
    }

    if (existed) {
      deploymentLog.write({
        deploymentId,
        source: 'SYSTEM',
        level: 'SUCCESS',
        message: 'Registry record deleted.',
      });
    }

    return existed;
  }

  private async persist(record: DeploymentRegistryRecord): Promise<void> {
    if (isPersistenceEnabled()) {
      await deploymentRepository.upsert(record);
    }
  }
}

export const deploymentRegistry = new DeploymentRegistryService();

function cloneRecord(
  record: DeploymentRegistryRecord,
): DeploymentRegistryRecord {
  return {
    ...record,
    runtimeSnapshot: record.runtimeSnapshot
      ? { ...record.runtimeSnapshot, environment: { ...record.runtimeSnapshot.environment } }
      : null,
  };
}

function writeStatusLog(
  deploymentId: string,
  status: DeploymentStatus,
  prefix: string,
): void {
  deploymentLog.write({
    deploymentId,
    source: 'SYSTEM',
    level:
      status === 'FAILED'
        ? 'ERROR'
        : status === 'RUNNING' || status === 'DELETED'
          ? 'SUCCESS'
          : 'INFO',
    message: `${prefix}: ${status}.`,
  });
}
