/**
 * Docker state reconciler.
 *
 * The registry and port allocator live in process memory, so a backend
 * restart used to orphan running `publy-*` containers: invisible to the
 * dashboard and squatting on ports the allocator thought were free. On boot
 * this service adopts those containers back into the registry (Docker is the
 * source of truth) and re-reserves their published host ports.
 */
import { dockerClient } from './docker-client.service';
import { deploymentLog } from './deployment-log.service';
import { deploymentRegistry } from './deployment-registry.service';
import { portAllocator } from './port-allocator.service';
import { projectRegistry } from './project-registry.service';

const CONTAINER_NAME_PATTERN = /^publy-([A-Za-z0-9._-]+)$/;

export type ReconcileResult = {
  adopted: number;
  alreadyTracked: number;
};

/**
 * Adopts untracked `publy-*` containers into the registry. Safe to call on
 * every boot; already-tracked deployments are left untouched.
 */
export async function reconcileDockerState(): Promise<ReconcileResult> {
  const containerNames = await dockerClient.listContainerNames('publy-');
  const result: ReconcileResult = { adopted: 0, alreadyTracked: 0 };

  for (const containerName of containerNames) {
    const match = containerName.match(CONTAINER_NAME_PATTERN);

    if (!match) {
      continue;
    }

    const deploymentId = match[1];

    if (deploymentRegistry.get(deploymentId)) {
      result.alreadyTracked += 1;
      continue;
    }

    const inspection = await dockerClient.inspectContainer(containerName);

    if (!inspection) {
      continue;
    }

    const running = inspection.running;
    const hostPort = inspection.hostPort;

    // Restore project linkage from container labels: same application name →
    // same project; the labelled number keeps its place in history.
    const applicationName =
      inspection.labels['publy.application-name'] ?? null;
    let projectId: string | null = null;
    let deploymentNumber: number | null = null;

    if (applicationName) {
      projectId = projectRegistry.ensureProject(applicationName).projectId;
      const labelledNumber = Number.parseInt(
        inspection.labels['publy.deployment-number'] ?? '',
        10,
      );
      deploymentNumber =
        Number.isInteger(labelledNumber) && labelledNumber > 0
          ? labelledNumber
          : projectRegistry.nextDeploymentNumber(projectId);
    }

    deploymentRegistry.create({
      deploymentId,
      applicationName,
      projectId,
      deploymentNumber,
      status: running ? 'RUNNING' : 'STOPPED',
    });
    deploymentRegistry.update(deploymentId, {
      containerId: inspection.id,
      containerName,
      imageName: inspection.imageName || null,
      hostPort,
      url: running && hostPort ? `http://localhost:${hostPort}` : null,
      startedAt: inspection.startedAt || null,
    });

    if (running && hostPort) {
      portAllocator.reserve(hostPort);
    }

    // Adopted running containers count as the live share target when none set.
    if (running && projectId) {
      const project = projectRegistry.get(projectId);
      if (project && !project.latestSuccessfulDeploymentId) {
        projectRegistry.setLatestSuccessfulDeployment(projectId, deploymentId);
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

  return result;
}
