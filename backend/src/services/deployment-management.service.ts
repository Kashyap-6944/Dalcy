/**
 * Deployment management service.
 *
 * Coordinates lifecycle actions against registry records and DockerClient.
 * This is intentionally separate from the deployment creation pipeline.
 */
import { cleanupDeploymentArtifacts } from './artifact-cleanup.service';
import { appProxyService } from './app-proxy.service';
import { dockerClient } from './docker-client.service';
import { deploymentLog } from './deployment-log.service';
import {
  deploymentRegistry,
  type DeploymentRegistryRecord,
} from './deployment-registry.service';
import { portAllocator } from './port-allocator.service';
import { resolveRuntimeHttpOrigin } from './runtime-target';

export type DeploymentManagementSuccess = {
  success: true;
  deployment: DeploymentRegistryRecord;
  logs: string[];
};

export type DeploymentDeletionSuccess = {
  success: true;
  deploymentId: string;
  logs: string[];
};

export type DeploymentManagementFailure = {
  success: false;
  error: string;
  logs: string[];
  notFound?: boolean;
};

export type DeploymentManagementResult =
  | DeploymentManagementSuccess
  | DeploymentManagementFailure;

export type DeploymentDeletionResult =
  | DeploymentDeletionSuccess
  | DeploymentManagementFailure;

export class DeploymentManagementService {
  async stop(deploymentId: string): Promise<DeploymentManagementResult> {
    const record = deploymentRegistry.get(deploymentId);
    const logs: string[] = [];
    writeManagementLog(deploymentId, 'INFO', 'Stop requested.');

    if (!record) {
      return notFound(deploymentId, logs);
    }

    if (!record.containerName) {
      return {
        success: false,
        error: `Deployment "${deploymentId}" has no container.`,
        logs,
      };
    }

    const inspection = await dockerClient.inspectContainer(record.containerName);

    if (inspection?.running) {
      const stopped = await dockerClient.stopContainer(record.containerName);
      logs.push(...stopped.logs);
      writeDockerLogs(deploymentId, 'CONTAINER', stopped.logs);

      if (stopped.exitCode !== 0) {
        return dockerFailure('stop', stopped.stderr, logs);
      }
    }

    if (record.hostPort !== null) {
      portAllocator.release(record.hostPort);
    }

    appProxyService.closeSockets(deploymentId);

    const deployment = await deploymentRegistry.update(deploymentId, {
      status: 'STOPPED',
      completedAt: new Date().toISOString(),
    });

    writeManagementLog(deploymentId, 'SUCCESS', 'Deployment stopped.');
    return { success: true, deployment, logs };
  }

  async restart(deploymentId: string): Promise<DeploymentManagementResult> {
    const record = deploymentRegistry.get(deploymentId);
    const logs: string[] = [];
    writeManagementLog(deploymentId, 'INFO', 'Restart requested.');

    if (!record) {
      return notFound(deploymentId, logs);
    }

    if (!record.containerName) {
      return {
        success: false,
        error: `Deployment "${deploymentId}" has no container to restart.`,
        logs,
      };
    }

    const current = await dockerClient.inspectContainer(record.containerName);

    if (!current) {
      return {
        success: false,
        error: `Container "${record.containerName}" does not exist.`,
        logs,
      };
    }

    if (current.running) {
      appProxyService.closeSockets(deploymentId);
      const stopped = await dockerClient.stopContainer(record.containerName);
      logs.push(...stopped.logs);
      writeDockerLogs(deploymentId, 'CONTAINER', stopped.logs);

      if (stopped.exitCode !== 0) {
        return dockerFailure('stop for restart', stopped.stderr, logs);
      }
    }

    const started = await dockerClient.startContainer(record.containerName);
    logs.push(...started.logs);
    writeDockerLogs(deploymentId, 'CONTAINER', started.logs);

    if (started.exitCode !== 0) {
      return dockerFailure('restart', started.stderr, logs);
    }

    const inspection = await waitForRunning(
      deploymentId,
      record.containerName,
      logs,
    );

    if (!inspection?.running) {
      const containerLogs = await dockerClient.getContainerLogs(
        record.containerName,
      );
      logs.push(...containerLogs.logs);
      writeDockerLogs(deploymentId, 'APPLICATION', containerLogs.logs);
      return {
        success: false,
        error: `Container "${record.containerName}" did not reach running state.`,
        logs,
      };
    }

    const deployment = await deploymentRegistry.update(deploymentId, {
      status: 'RUNNING',
      startedAt: inspection.startedAt,
      completedAt: new Date().toISOString(),
      url: resolveRuntimeHttpOrigin({
        containerName: record.containerName,
        hostPort: record.hostPort,
        containerPort: record.runtimeSnapshot?.exposedPort ?? null,
      }),
    });

    writeManagementLog(deploymentId, 'SUCCESS', 'Deployment restarted.');
    return { success: true, deployment, logs };
  }

  async delete(deploymentId: string): Promise<DeploymentDeletionResult> {
    const record = deploymentRegistry.get(deploymentId);
    const logs: string[] = [];
    writeManagementLog(deploymentId, 'INFO', 'Delete requested.');

    if (!record) {
      return notFound(deploymentId, logs);
    }

    if (
      record.containerName &&
      (await dockerClient.containerExists(record.containerName))
    ) {
      const inspection = await dockerClient.inspectContainer(
        record.containerName,
      );

      if (inspection?.running) {
        const stopped = await dockerClient.stopContainer(record.containerName);
        logs.push(...stopped.logs);
        writeDockerLogs(deploymentId, 'CONTAINER', stopped.logs);

        if (stopped.exitCode !== 0) {
          return dockerFailure('stop before delete', stopped.stderr, logs);
        }
      }

      const removed = await dockerClient.removeContainer(record.containerName);
      logs.push(...removed.logs);
      writeDockerLogs(deploymentId, 'CONTAINER', removed.logs);

      if (removed.exitCode !== 0) {
        return dockerFailure('remove', removed.stderr, logs);
      }
    }

    if (record.hostPort !== null) {
      portAllocator.release(record.hostPort);
    }

    appProxyService.closeSockets(deploymentId);

    await cleanupDeploymentArtifacts({
      deploymentId,
      removeImage: true,
      removeWorkspace: true,
      removeContainer: false,
    });

    await deploymentRegistry.update(deploymentId, {
      status: 'DELETED',
      completedAt: new Date().toISOString(),
    });
    await deploymentRegistry.delete(deploymentId);
    writeManagementLog(deploymentId, 'SUCCESS', 'Deployment deleted.');

    return { success: true, deploymentId, logs };
  }
}

export const deploymentManagement = new DeploymentManagementService();

function notFound(
  deploymentId: string,
  logs: string[],
): DeploymentManagementFailure {
  return {
    success: false,
    error: `Deployment "${deploymentId}" not found.`,
    logs,
    notFound: true,
  };
}

function dockerFailure(
  operation: string,
  stderr: string,
  logs: string[],
): DeploymentManagementFailure {
  return {
    success: false,
    error: stderr.trim() || `Docker ${operation} operation failed.`,
    logs,
  };
}

async function waitForRunning(
  deploymentId: string,
  containerName: string,
  logs: string[],
) {
  const deadline = Date.now() + 10_000;

  while (Date.now() < deadline) {
    const inspection = await dockerClient.inspectContainer(containerName);

    if (inspection) {
      logs.push(`[inspect] status=${inspection.status}`);

      if (
        inspection.running ||
        inspection.status === 'exited' ||
        inspection.status === 'dead'
      ) {
        deploymentLog.write({
          deploymentId,
          source: 'CONTAINER',
          level: inspection.running ? 'SUCCESS' : 'WARNING',
          message: `Container status is ${inspection.status}.`,
        });
        return inspection;
      }
    }

    await new Promise((resolve) => setTimeout(resolve, 250));
  }

  return dockerClient.inspectContainer(containerName);
}

function writeManagementLog(
  deploymentId: string,
  level: 'INFO' | 'SUCCESS' | 'ERROR',
  message: string,
): void {
  deploymentLog.write({
    deploymentId,
    source: 'SYSTEM',
    level,
    message,
  });
}

function writeDockerLogs(
  deploymentId: string,
  source: 'CONTAINER' | 'APPLICATION',
  logs: string[],
): void {
  for (const line of logs) {
    const match = line.match(/^\[(stdout|stderr|error)\]\s?(.*)$/);
    deploymentLog.write({
      deploymentId,
      source,
      level:
        match?.[1] === 'stderr' || match?.[1] === 'error' ? 'ERROR' : 'INFO',
      message: match?.[2] ?? line,
    });
  }
}
