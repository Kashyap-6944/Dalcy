/**
 * Docker state reconciler.
 *
 * PostgreSQL is the source of truth for domain history. On boot:
 *   1. Persistence already hydrated projects/deployments and reserved
 *      RUNNING ports from the database.
 *   2. This service inspects live `publy-*` containers.
 *   3. Known containers confirm/update existing records.
 *   4. Unknown Publy containers are adopted only when they already
 *      belong to a persisted project (label publy.project-id).
 */
import { dockerClient } from './docker-client.service';
import { deploymentLog } from './deployment-log.service';
import { deploymentRegistry } from './deployment-registry.service';
import { portAllocator } from './port-allocator.service';
import { projectRegistry } from './project-registry.service';
import { resolveRuntimeHttpOrigin } from './runtime-target';

const CONTAINER_NAME_PATTERN =
  /^publy-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

export type ReconcileResult = {
  adopted: number;
  alreadyTracked: number;
  confirmed: number;
};

/**
 * Confirms known containers and adopts untracked `publy-*` containers.
 * Safe to call on every boot.
 */
export async function reconcileDockerState(): Promise<ReconcileResult> {
  const containerNames = await dockerClient.listContainerNames('publy-');
  const result: ReconcileResult = {
    adopted: 0,
    alreadyTracked: 0,
    confirmed: 0,
  };
  const seenDeploymentIds = new Set<string>();

  for (const containerName of containerNames) {
    const match = containerName.match(CONTAINER_NAME_PATTERN);

    if (!match) {
      continue;
    }

    const deploymentId = match[1];
    seenDeploymentIds.add(deploymentId);
    const inspection = await dockerClient.inspectContainer(containerName);

    if (!inspection) {
      continue;
    }

    const existing = deploymentRegistry.get(deploymentId);

    if (existing) {
      await confirmKnownContainer(existing.deploymentId, containerName, inspection);
      result.alreadyTracked += 1;
      result.confirmed += 1;
      continue;
    }

    const running = inspection.running;
    const hostPort = inspection.hostPort;

    const applicationName =
      inspection.labels['publy.application-name'] ?? null;
    const labelledProjectId = inspection.labels['publy.project-id'] ?? null;
    let projectId: string | null = null;
    let deploymentNumber: number | null = null;

    if (labelledProjectId && projectRegistry.get(labelledProjectId)) {
      projectId = labelledProjectId;
    }

    if (projectId) {
      const labelledNumber = Number.parseInt(
        inspection.labels['publy.deployment-number'] ?? '',
        10,
      );
      if (Number.isInteger(labelledNumber) && labelledNumber > 0) {
        deploymentNumber = labelledNumber;
        await projectRegistry.noteDeploymentNumber(projectId, labelledNumber);
      } else {
        deploymentNumber = await projectRegistry.nextDeploymentNumber(projectId);
      }
    }

    await deploymentRegistry.create({
      deploymentId,
      applicationName,
      projectId,
      deploymentNumber,
      status: running ? 'RUNNING' : 'STOPPED',
    });
    await deploymentRegistry.update(deploymentId, {
      containerId: inspection.id,
      containerName,
      imageName: inspection.imageName || null,
      hostPort,
      url: running
        ? resolveRuntimeHttpOrigin({
            containerName,
            hostPort,
            containerPort: null,
          })
        : null,
      startedAt: inspection.startedAt || null,
    });

    if (running && hostPort) {
      portAllocator.reserve(hostPort);
    }

    if (running && projectId) {
      const project = projectRegistry.get(projectId);
      if (project && !project.latestSuccessfulDeploymentId) {
        await projectRegistry.setLatestSuccessfulDeployment(projectId, deploymentId);
      }
    }

    deploymentLog.write({
      deploymentId,
      source: 'SYSTEM',
      level: 'INFO',
      message: `Adopted existing container "${containerName}" after backend restart (${
        running ? `running on port ${hostPort}` : 'stopped'
      }).`,
    });
    result.adopted += 1;
  }

  for (const deployment of deploymentRegistry.list()) {
    if (
      deployment.status === 'RUNNING' &&
      deployment.containerName &&
      !seenDeploymentIds.has(deployment.deploymentId)
    ) {
      const stillThere = await dockerClient.inspectContainer(
        deployment.containerName,
      );
      if (!stillThere) {
        if (deployment.hostPort !== null) {
          portAllocator.release(deployment.hostPort);
        }
        await deploymentRegistry.update(deployment.deploymentId, {
          status: 'STOPPED',
          url: null,
        });
      }
    }
  }

  return result;
}

async function confirmKnownContainer(
  deploymentId: string,
  containerName: string,
  inspection: {
    id: string;
    running: boolean;
    hostPort: number | null;
    imageName: string;
    startedAt: string;
  },
): Promise<void> {
  const existing = deploymentRegistry.get(deploymentId);
  if (!existing) {
    return;
  }

  const hostPort = inspection.hostPort ?? existing.hostPort;
  const running = inspection.running;

  if (running && hostPort) {
    portAllocator.reserve(hostPort);
    await deploymentRegistry.update(deploymentId, {
      containerId: inspection.id,
      containerName,
      imageName: inspection.imageName || existing.imageName,
      hostPort,
      status: 'RUNNING',
      url: resolveRuntimeHttpOrigin({
        containerName,
        hostPort,
        containerPort: existing.runtimeSnapshot?.exposedPort ?? null,
      }),
      startedAt: inspection.startedAt || existing.startedAt,
    });
    return;
  }

  if (existing.status === 'RUNNING') {
    if (existing.hostPort !== null) {
      portAllocator.release(existing.hostPort);
    }
    await deploymentRegistry.update(deploymentId, {
      containerId: inspection.id,
      containerName,
      imageName: inspection.imageName || existing.imageName,
      hostPort,
      status: 'STOPPED',
      url: null,
    });
  }
}
