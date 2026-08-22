/**
 * Deployment registry service.
 *
 * Stores deployment lifecycle metadata in memory for the MVP. The public API
 * is storage-agnostic so a PostgreSQL implementation can replace the Map later.
 */
import type {
  ProjectFramework,
  ProjectRuntime,
} from './project-analyzer.service';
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
  startedAt: string | null;
  completedAt: string | null;
  updatedAt: string;
};

export type CreateDeploymentInput = {
  deploymentId: string;
  projectId?: string | null;
  deploymentNumber?: number | null;
  applicationName?: string | null;
  status?: DeploymentStatus;
};

export type DeploymentUpdate = Partial<
  Omit<DeploymentRegistryRecord, 'deploymentId' | 'updatedAt'>
>;

export class DeploymentRegistryError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeploymentRegistryError';
  }
}

/**
 * Process-local implementation. Data is intentionally lost on process restart.
 */
export class DeploymentRegistryService {
  private readonly deployments = new Map<string, DeploymentRegistryRecord>();

  create(input: CreateDeploymentInput): DeploymentRegistryRecord {
    const existing = this.deployments.get(input.deploymentId);

    if (existing) {
      return cloneRecord(existing);
    }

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
      startedAt: null,
      completedAt: null,
      updatedAt: new Date().toISOString(),
    };

    this.deployments.set(record.deploymentId, record);
    writeStatusLog(record.deploymentId, record.status, 'Registry record created');
    return cloneRecord(record);
  }

  update(
    deploymentId: string,
    update: DeploymentUpdate,
  ): DeploymentRegistryRecord {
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
      updatedAt: new Date().toISOString(),
    };

    this.deployments.set(deploymentId, record);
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

  delete(deploymentId: string): boolean {
    const deleted = this.deployments.delete(deploymentId);

    if (deleted) {
      deploymentLog.write({
        deploymentId,
        source: 'SYSTEM',
        level: 'SUCCESS',
        message: 'Registry record deleted.',
      });
    }

    return deleted;
  }
}

export const deploymentRegistry = new DeploymentRegistryService();

function cloneRecord(
  record: DeploymentRegistryRecord,
): DeploymentRegistryRecord {
  return { ...record };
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
