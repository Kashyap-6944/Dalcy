/**
 * HTTP-safe views of deployments and runtime plans.
 *
 * User runtime environment values stay in PostgreSQL / Docker and must not
 * appear on normal or admin JSON responses.
 */
import { classifyDeploymentFailure } from '../deployments/failure-model';
import type { PublicDeploymentFailure } from '../deployments/failure-model';
import { buildPublicUrl } from '../config/public-url';
import { projectRegistry } from '../services/project-registry.service';
import type { DeploymentRegistryRecord } from '../services/deployment-registry.service';
import type { RuntimePlan } from '../services/runtime-planner.service';

export type PublicRuntimeSnapshot = Omit<
  NonNullable<DeploymentRegistryRecord['runtimeSnapshot']>,
  'environment'
>;

export type PublicDeploymentRecord = Omit<
  DeploymentRegistryRecord,
  'runtimeSnapshot'
> & {
  runtimeSnapshot: PublicRuntimeSnapshot | null;
  publicUrl: string | null;
  failure?: PublicDeploymentFailure | null;
  queued?: boolean;
};

export function omitEnvironment<T extends { environment?: unknown }>(
  value: T,
): Omit<T, 'environment'> {
  const rest = { ...value };
  delete rest.environment;
  return rest;
}

export function toPublicRuntimeSnapshot(
  snapshot: DeploymentRegistryRecord['runtimeSnapshot'] | null | undefined,
): PublicRuntimeSnapshot | null {
  if (!snapshot) {
    return null;
  }
  return omitEnvironment(snapshot);
}

export function toPublicRuntimePlan(
  plan: RuntimePlan | null | undefined,
): Omit<RuntimePlan, 'environment'> | null {
  if (!plan) {
    return null;
  }
  return omitEnvironment(plan);
}

export function publicUrlForDeployment(
  record: Pick<DeploymentRegistryRecord, 'projectId' | 'applicationName'>,
): string | null {
  const project = record.projectId
    ? projectRegistry.get(record.projectId)
    : undefined;
  const slug = project?.shareSlug ?? record.applicationName;
  if (!slug) {
    return null;
  }
  return buildPublicUrl(slug);
}

export function toPublicDeployment(
  record: DeploymentRegistryRecord,
  options?: {
    failedStage?: string | null;
    error?: string | null;
    code?: string | null;
    queued?: boolean;
  },
): PublicDeploymentRecord {
  const publicRecord: PublicDeploymentRecord = {
    ...record,
    runtimeSnapshot: toPublicRuntimeSnapshot(record.runtimeSnapshot),
    publicUrl: publicUrlForDeployment(record),
  };

  if (options?.queued) {
    publicRecord.queued = true;
  }

  if (record.status === 'FAILED') {
    publicRecord.failure = classifyDeploymentFailure({
      failedStage: options?.failedStage,
      error: options?.error,
      code: options?.code,
    });
  }

  return publicRecord;
}
