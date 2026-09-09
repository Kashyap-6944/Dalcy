import { randomUUID } from 'node:crypto';
import { isPersistenceEnabled } from '../db/pool';
import { activityRepository } from '../db/repositories/activity.repository';
import { PersistQueue } from '../db/persist-queue';

export const deploymentActivityStages = [
  'UPLOAD_STARTED',
  'UPLOAD_COMPLETED',
  'PROJECT_ANALYSIS_STARTED',
  'PROJECT_ANALYZED',
  'RUNTIME_PLANNING_STARTED',
  'RUNTIME_PLANNED',
  'DOCKERFILE_GENERATION_STARTED',
  'DOCKERFILE_GENERATED',
  'DOCKER_BUILD_STARTED',
  'DOCKER_BUILD_COMPLETED',
  'BUILD_QUEUED',
  'CONTAINER_STARTING',
  'CONTAINER_RUNNING',
  'HEALTH_CHECK_PASSED',
  'DEPLOYMENT_COMPLETED',
  'STOPPING',
  'STOPPED',
  'RESTARTING',
  'RESTARTED',
  'DELETING',
  'DELETED',
  'FAILED',
] as const;

export type DeploymentActivityStage =
  (typeof deploymentActivityStages)[number];

export type DeploymentActivityLevel =
  | 'INFO'
  | 'SUCCESS'
  | 'WARNING'
  | 'ERROR';

export type DeploymentActivityMetadata = Record<string, unknown>;

export type DeploymentActivity = {
  id: string;
  deploymentId: string;
  timestamp: string;
  stage: DeploymentActivityStage;
  level: DeploymentActivityLevel;
  message: string;
  metadata: DeploymentActivityMetadata;
};

export type RecordDeploymentActivityInput = Omit<
  DeploymentActivity,
  'id' | 'timestamp' | 'metadata'
> & {
  metadata?: DeploymentActivityMetadata;
};

/**
 * Process-local append-only activity store.
 *
 * Activities intentionally outlive registry deletion so a DELETED event remains
 * available for audit views until this process restarts.
 */
export class DeploymentActivityService {
  private readonly activities = new Map<string, DeploymentActivity[]>();
  private readonly persistQueue = new PersistQueue();

  hydrate(entries: DeploymentActivity[]): void {
    this.activities.clear();
    for (const activity of entries) {
      const list = this.activities.get(activity.deploymentId) ?? [];
      list.push(cloneActivity(activity));
      this.activities.set(activity.deploymentId, list);
    }
  }

  async flush(): Promise<void> {
    await this.persistQueue.flush();
  }

  record(input: RecordDeploymentActivityInput): DeploymentActivity {
    const activity: DeploymentActivity = {
      id: randomUUID(),
      deploymentId: input.deploymentId,
      timestamp: new Date().toISOString(),
      stage: input.stage,
      level: input.level,
      message: input.message,
      metadata: { ...input.metadata },
    };

    const deploymentActivities =
      this.activities.get(input.deploymentId) ?? [];
    deploymentActivities.push(activity);
    this.activities.set(input.deploymentId, deploymentActivities);

    if (isPersistenceEnabled()) {
      this.persistQueue.enqueue(() => activityRepository.insert(activity));
    }

    return cloneActivity(activity);
  }

  list(deploymentId: string): DeploymentActivity[] {
    return (this.activities.get(deploymentId) ?? []).map(cloneActivity);
  }
}

export const deploymentActivity = new DeploymentActivityService();

function cloneActivity(activity: DeploymentActivity): DeploymentActivity {
  return {
    ...activity,
    metadata: { ...activity.metadata },
  };
}
