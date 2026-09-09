/**
 * Container runner service.
 *
 * Allocates a host port and coordinates container startup through
 * DockerClientService. This service never executes Docker CLI commands itself.
 */
import {
  dockerClient,
  type DockerClientService,
  type DockerContainerInspection,
} from './docker-client.service';
import {
  portAllocator,
  PortAllocatorError,
  type PortAllocatorService,
} from './port-allocator.service';
import { env } from '../config/env';
import { deploymentLog } from './deployment-log.service';
import type { RuntimePlan } from './runtime-planner.service';
import { resolveRuntimeHttpOrigin } from './runtime-target';

export type ContainerRunInput = {
  deploymentId: string;
  imageName: string;
  plan: RuntimePlan;
  /** User-defined variables from publy.json "env", injected at run time. */
  environment?: Record<string, string>;
  /** Stored as container labels so restarts can rediscover project linkage. */
  applicationName?: string | null;
  projectId?: string | null;
  deploymentNumber?: number | null;
};

export type ContainerRunSuccess = {
  success: true;
  containerId: string;
  containerName: string;
  hostPort: number;
  containerPort: number;
  startedAt: string;
  status: 'running';
  startupDurationMs: number;
  logs: string[];
};

export type ContainerRunFailure = {
  success: false;
  logs: string[];
  error: string;
  hostPort?: number;
};

export type ContainerRunResult = ContainerRunSuccess | ContainerRunFailure;

/**
 * Runs and verifies one detached container per deployment.
 */
export class ContainerRunnerService {
  constructor(
    private readonly docker: DockerClientService = dockerClient,
    private readonly ports: PortAllocatorService = portAllocator,
  ) {}

  /**
   * Allocates a host port, then:
   * `docker run -d --name publy-{id} -p HOST:CONTAINER IMAGE`
   */
  async run(input: ContainerRunInput): Promise<ContainerRunResult> {
    const deploymentId = assertSafeDeploymentId(input.deploymentId);
    const containerName = `publy-${deploymentId}`;
    const containerPort = input.plan.exposedPort;
    const logs: string[] = [];
    let hostPort: number | undefined;
    const startedAt = Date.now();

    try {
      hostPort = await this.ports.allocate();
    } catch (error) {
      const message =
        error instanceof PortAllocatorError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Failed to allocate host port.';
      deploymentLog.write({
        deploymentId,
        source: 'CONTAINER',
        level: 'ERROR',
        message,
      });
      return { success: false, logs, error: message };
    }

    deploymentLog.write({
      deploymentId,
      source: 'CONTAINER',
      level: 'INFO',
      message: `Allocated host port ${hostPort}.`,
    });

    if (!(await this.docker.imageExists(input.imageName))) {
      this.ports.release(hostPort);
      deploymentLog.write({
        deploymentId,
        source: 'CONTAINER',
        level: 'ERROR',
        message: `Image "${input.imageName}" does not exist.`,
      });
      return {
        success: false,
        logs,
        error: `Image "${input.imageName}" does not exist.`,
        hostPort,
      };
    }

    const projectEnvironment = input.environment ?? {};
    const projectEnvironmentCount = Object.keys(projectEnvironment).length;

    if (projectEnvironmentCount > 0) {
      deploymentLog.write({
        deploymentId,
        source: 'CONTAINER',
        level: 'INFO',
        message: `Injecting ${projectEnvironmentCount} project environment variable(s) from publy.json.`,
      });
    }

    // Project env may override plan defaults (e.g. NODE_ENV); PORT stays ours.
    const environment = {
      ...input.plan.environment,
      ...projectEnvironment,
      PORT: String(containerPort),
    };

    const labels: Record<string, string> = {
      'publy.deployment-id': deploymentId,
    };

    if (input.applicationName) {
      labels['publy.application-name'] = input.applicationName;
    }

    if (input.projectId) {
      labels['publy.project-id'] = input.projectId;
    }

    if (input.deploymentNumber) {
      labels['publy.deployment-number'] = String(input.deploymentNumber);
    }

    deploymentLog.write({
      deploymentId,
      source: 'CONTAINER',
      level: 'INFO',
      message: `Runtime limits memory=${env.runtimeMemoryLimit} cpus=${env.runtimeCpuLimit}.`,
    });

    const result = await this.docker.runContainer({
      containerName,
      imageName: input.imageName,
      hostPort,
      containerPort,
      environment,
      labels,
      memoryLimit: env.runtimeMemoryLimit,
      cpuLimit: env.runtimeCpuLimit,
    });
    logs.push(...result.logs);
    writeCommandLogs(deploymentId, 'CONTAINER', result.logs);

    if (result.exitCode !== 0) {
      this.ports.release(hostPort);

      const error =
        extractLastError(logs) ||
        `Docker run failed with exit code ${result.exitCode}.`;

      return {
        success: false,
        logs,
        error,
        hostPort,
      };
    }

    const containerId = result.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || '';

    if (!containerId) {
      this.ports.release(hostPort);
      return {
        success: false,
        logs,
        error: `Container started but id for "${containerName}" could not be resolved.`,
        hostPort,
      };
    }

    deploymentLog.write({
      deploymentId,
      source: 'CONTAINER',
      level: 'SUCCESS',
      message: `Container ${containerName} started.`,
    });

    const inspection = await this.waitForRunningContainer(
      deploymentId,
      containerName,
      logs,
    );
    const startupDurationMs = Date.now() - startedAt;

    if (!inspection?.running) {
      const containerLogs = await this.docker.getContainerLogs(containerName);
      logs.push(...containerLogs.logs);
      writeCommandLogs(deploymentId, 'APPLICATION', containerLogs.logs);
      this.ports.release(hostPort);

      return {
        success: false,
        logs,
        error: inspection
          ? `Container exited during startup (status=${inspection.status}, exitCode=${inspection.exitCode}).`
          : 'Container did not reach running state within 10 seconds.',
        hostPort,
      };
    }

    // The container process being alive is not enough — verify the app
    // actually answers HTTP on its published port before declaring RUNNING.
    const probe = await this.probeHttpHealth(
      deploymentId,
      {
        containerName,
        hostPort,
        containerPort: input.plan.exposedPort,
      },
      input.plan.healthCheck,
    );

    if (!probe.healthy) {
      const containerLogs = await this.docker.getContainerLogs(containerName);
      logs.push(...containerLogs.logs);
      writeCommandLogs(deploymentId, 'APPLICATION', containerLogs.logs);

      // Best-effort teardown so a FAILED deployment doesn't hold the port.
      await this.docker.stopContainer(containerName);
      await this.docker.removeContainer(containerName);
      this.ports.release(hostPort);

      const error = `Health check failed: ${probe.detail}`;
      deploymentLog.write({
        deploymentId,
        source: 'CONTAINER',
        level: 'ERROR',
        message: error,
      });

      return { success: false, logs, error, hostPort };
    }

    deploymentLog.write({
      deploymentId,
      source: 'CONTAINER',
      level: 'SUCCESS',
      message: `Health check passed (${probe.detail}); container is running (${Date.now() - startedAt}ms).`,
    });
    const applicationLogs = await this.docker.getContainerLogs(containerName);
    logs.push(...applicationLogs.logs);
    writeCommandLogs(deploymentId, 'APPLICATION', applicationLogs.logs);

    return {
      success: true,
      containerId: inspection.id,
      containerName,
      hostPort,
      containerPort,
      startedAt: inspection.startedAt,
      status: 'running',
      startupDurationMs,
      logs,
    };
  }

  /**
   * Polls the health check path over HTTP until the application responds.
   * Any HTTP status below 500 counts as alive (404 on "/" is still a live
   * server); connection errors and 5xx keep polling until the deadline.
   */
  private async probeHttpHealth(
    deploymentId: string,
    target: {
      containerName: string;
      hostPort: number;
      containerPort: number;
    },
    healthCheckPath: string,
  ): Promise<{ healthy: boolean; detail: string }> {
    const targetPath = healthCheckPath.startsWith('/')
      ? healthCheckPath
      : `/${healthCheckPath}`;
    const origin = resolveRuntimeHttpOrigin({
      containerName: target.containerName,
      hostPort: target.hostPort,
      containerPort: target.containerPort,
    });
    if (!origin) {
      return { healthy: false, detail: 'no runtime origin' };
    }
    const url = `${origin}${targetPath}`;
    const deadline = Date.now() + 30_000;
    let lastFailure = 'no response';

    deploymentLog.write({
      deploymentId,
      source: 'CONTAINER',
      level: 'INFO',
      message: `Probing health check at ${url}.`,
    });

    while (Date.now() < deadline) {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.timeout(5_000),
          redirect: 'manual',
        });

        if (response.status < 500) {
          return { healthy: true, detail: `HTTP ${response.status} on ${targetPath}` };
        }

        lastFailure = `HTTP ${response.status}`;
      } catch (error) {
        lastFailure =
          error instanceof Error && error.name === 'TimeoutError'
            ? 'request timed out'
            : 'connection refused';
      }

      await delay(500);
    }

    return {
      healthy: false,
      detail: `no healthy HTTP response from ${url} within 30s (last: ${lastFailure}).`,
    };
  }

  private async waitForRunningContainer(
    deploymentId: string,
    containerName: string,
    logs: string[],
  ): Promise<DockerContainerInspection | null> {
    const deadline = Date.now() + 10_000;

    while (Date.now() < deadline) {
      const inspection = await this.docker.inspectContainer(containerName);

      if (!inspection) {
        await delay(250);
        continue;
      }

      logs.push(`[inspect] status=${inspection.status}`);

      if (
        inspection.running ||
        inspection.status === 'exited' ||
        inspection.status === 'dead'
      ) {
        deploymentLog.write({
          deploymentId,
          source: 'CONTAINER',
          level: inspection.running ? 'INFO' : 'WARNING',
          message: `Container status is ${inspection.status}.`,
        });
        return inspection;
      }

      await delay(250);
    }

    return this.docker.inspectContainer(containerName);
  }
}

/** Shared singleton for deploy run API and orchestrator. */
export const containerRunner = new ContainerRunnerService();

function extractLastError(logs: string[]): string | undefined {
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const line = logs[i];
    if (line.includes('[stderr]') || line.includes('[error]')) {
      return line.replace(/^\[(stderr|error)\]\s*/, '');
    }
  }
  return undefined;
}

function writeCommandLogs(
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

function assertSafeDeploymentId(deploymentId: string): string {
  const trimmed = deploymentId.trim();

  if (!trimmed) {
    throw new Error('deploymentId is required.');
  }

  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new Error('deploymentId contains invalid path characters.');
  }

  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    throw new Error('deploymentId contains invalid characters.');
  }

  return trimmed;
}

function delay(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}
