/**
 * Container runner service.
 *
 * Responsibility: start a built Publy image with `docker run -d`, publishing
 * an allocated host port to the container's listen port from RuntimePlan.
 * No Nginx, SSL, volumes, networks, restart policies, or health checks.
 */
import { spawn } from 'node:child_process';
import {
  portAllocator,
  PortAllocatorError,
} from './port-allocator.service';
import type { RuntimePlan } from './runtime-planner.service';

export type ContainerRunInput = {
  deploymentId: string;
  imageName: string;
  plan: RuntimePlan;
};

export type ContainerRunSuccess = {
  success: true;
  containerId: string;
  containerName: string;
  hostPort: number;
  containerPort: number;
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
 * Runs one detached container per deployment via Docker CLI (`spawn`).
 */
export class ContainerRunnerService {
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
      hostPort = await portAllocator.allocate();
    } catch (error) {
      const message =
        error instanceof PortAllocatorError
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Failed to allocate host port.';
      return { success: false, logs, error: message };
    }

    console.log(`Allocated Port ${hostPort}`);

    const args = [
      'run',
      '-d',
      '--name',
      containerName,
      '-p',
      `${hostPort}:${containerPort}`,
    ];

    for (const [key, value] of Object.entries(input.plan.environment ?? {})) {
      args.push('-e', `${key}=${value}`);
    }

    // Ensure the process inside the container listens on the planned port.
    if (!input.plan.environment?.PORT) {
      args.push('-e', `PORT=${containerPort}`);
    }

    args.push(input.imageName);

    const result = await runDockerCommand(args, logs);
    const startupDurationMs = Date.now() - startedAt;

    if (result.exitCode !== 0) {
      portAllocator.release(hostPort);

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
      portAllocator.release(hostPort);
      return {
        success: false,
        logs,
        error: `Container started but id for "${containerName}" could not be resolved.`,
        hostPort,
      };
    }

    console.log('Container Started');
    console.log(`Container ID ${containerId}`);
    console.log(`Startup Duration ${startupDurationMs}ms`);

    return {
      success: true,
      containerId,
      containerName,
      hostPort,
      containerPort,
      startupDurationMs,
      logs,
    };
  }
}

/** Shared singleton for deploy run API and orchestrator. */
export const containerRunner = new ContainerRunnerService();

type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
};

function runDockerCommand(args: string[], logs: string[]): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      windowsHide: true,
      env: process.env,
    });

    let stdout = '';
    let stderr = '';

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      appendLogChunks(logs, chunk, 'stdout');
    });

    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
      appendLogChunks(logs, chunk, 'stderr');
    });

    child.on('error', (error) => {
      const message = error.message.includes('ENOENT')
        ? 'Docker CLI not found. Install Docker and ensure `docker` is on PATH.'
        : error.message;
      logs.push(`[error] ${message}`);
      resolve({ exitCode: 1, stdout, stderr: stderr || message });
    });

    child.on('close', (code) => {
      resolve({
        exitCode: code ?? 1,
        stdout,
        stderr,
      });
    });
  });
}

function appendLogChunks(logs: string[], chunk: string, stream: 'stdout' | 'stderr'): void {
  for (const line of chunk.split(/\r?\n/)) {
    if (line.length === 0) {
      continue;
    }
    logs.push(`[${stream}] ${line}`);
  }
}

function extractLastError(logs: string[]): string | undefined {
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const line = logs[i];
    if (line.includes('[stderr]') || line.includes('[error]')) {
      return line.replace(/^\[(stderr|error)\]\s*/, '');
    }
  }
  return undefined;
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

/**
 * Checks that a local image tag exists (used by the /run API).
 */
export async function imageExists(imageName: string): Promise<boolean> {
  const logs: string[] = [];
  const result = await runDockerCommand(['image', 'inspect', imageName], logs);
  return result.exitCode === 0;
}
