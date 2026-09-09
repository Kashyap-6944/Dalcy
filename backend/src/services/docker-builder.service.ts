/**
 * Docker builder service.
 *
 * Responsibility: build a local Docker image from an extracted project +
 * generated Dockerfile via the Docker CLI (`spawn`). Does not run containers,
 * expose ports, create networks, push, or delete images.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { deploymentLog } from './deployment-log.service';
import { describeMissingBinaryFailure } from './node-package-manager.service';

export type DockerBuildInput = {
  deploymentId: string;
  /** Absolute path to uploads/{deploymentId}/project */
  projectPath: string;
  /** Absolute path to generated/{deploymentId}/Dockerfile */
  dockerfilePath: string;
  packageManager?: string;
  packageManagerVersion?: string | null;
  packageManagerProvisioning?: string;
  provisionCommands?: string[];
  timeoutMs?: number;
};

export type DockerBuildSuccess = {
  success: true;
  imageName: string;
  imageId: string;
  buildDurationMs: number;
  logs: string[];
};

export type DockerBuildFailure = {
  success: false;
  logs: string[];
  error: string;
};

export type DockerBuildResult = DockerBuildSuccess | DockerBuildFailure;

/**
 * Builds Publy deployment images with streaming-friendly `spawn` (not exec).
 */
export class DockerBuilderService {
  /**
   * Runs `docker build -t publy-{deploymentId} -f <Dockerfile> <projectPath>`.
   */
  async build(input: DockerBuildInput): Promise<DockerBuildResult> {
    const deploymentId = assertSafeDeploymentId(input.deploymentId);
    const imageName = `publy-${deploymentId}`;
    const projectPath = path.resolve(input.projectPath);
    const dockerfilePath = path.resolve(input.dockerfilePath);
    const logs: string[] = [];

    try {
      await assertPathExists(projectPath, 'Project path');
      await assertPathExists(dockerfilePath, 'Dockerfile path');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Invalid build paths.';
      deploymentLog.write({
        deploymentId,
        source: 'DOCKER',
        level: 'ERROR',
        message,
      });
      return { success: false, logs, error: message };
    }

    deploymentLog.write({
      deploymentId,
      source: 'DOCKER',
      level: 'INFO',
      message: `Running docker build for ${imageName}.`,
    });

    const startedAt = Date.now();

    const buildResult = await runDockerCommand(
      [
        'build',
        '-t',
        imageName,
        '-f',
        dockerfilePath,
        projectPath,
      ],
      logs,
      deploymentId,
      input.timeoutMs,
    );

    const buildDurationMs = Date.now() - startedAt;

    if (buildResult.timedOut) {
      const seconds = Math.round((input.timeoutMs ?? 0) / 1000) || 600;
      const error = `Build exceeded the maximum duration of ${seconds} seconds.`;
      deploymentLog.write({
        deploymentId,
        source: 'DOCKER',
        level: 'ERROR',
        message: error,
      });
      return { success: false, logs, error };
    }

    if (buildResult.exitCode !== 0) {
      const rawError =
        extractLastError(logs) ||
        `Docker build failed with exit code ${buildResult.exitCode}.`;
      const error = diagnosePackageManagerBuildFailure(rawError, input);

      deploymentLog.write({
        deploymentId,
        source: 'DOCKER',
        level: 'ERROR',
        message: `Docker build failed after ${buildDurationMs}ms: ${error}`,
      });

      return {
        success: false,
        logs,
        error,
      };
    }

    const imageIdResult = await runDockerCommand(
      ['image', 'inspect', '--format', '{{.Id}}', imageName],
      logs,
      deploymentId,
    );

    const imageId =
      imageIdResult.exitCode === 0
        ? imageIdResult.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || ''
        : '';

    if (!imageId) {
      deploymentLog.write({
        deploymentId,
        source: 'DOCKER',
        level: 'ERROR',
        message: `Image id for "${imageName}" could not be resolved.`,
      });
      return {
        success: false,
        logs,
        error: `Docker build succeeded but image id for "${imageName}" could not be resolved.`,
      };
    }

    deploymentLog.write({
      deploymentId,
      source: 'DOCKER',
      level: 'SUCCESS',
      message: `Image ${imageName} built successfully in ${buildDurationMs}ms.`,
    });

    return {
      success: true,
      imageName,
      imageId,
      buildDurationMs,
      logs,
    };
  }
}

/** Shared singleton for the deploy build endpoint. */
export const dockerBuilder = new DockerBuilderService();

type CommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  timedOut?: boolean;
};

/**
 * Spawns `docker` with the given args, appending stdout/stderr lines to `logs`.
 * Prefer spawn over exec so output can be streamed to clients in a later milestone.
 */
function runDockerCommand(
  args: string[],
  logs: string[],
  deploymentId: string,
  timeoutMs?: number,
): Promise<CommandResult> {
  return new Promise((resolve) => {
    const child = spawn('docker', args, {
      windowsHide: true,
      env: process.env,
    });

    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let timer: NodeJS.Timeout | undefined;

    const finish = (exitCode: number) => {
      if (settled) {
        return;
      }
      settled = true;
      if (timer) {
        clearTimeout(timer);
      }
      resolve({
        exitCode,
        stdout,
        stderr,
        timedOut,
      });
    };

    if (timeoutMs && timeoutMs > 0) {
      timer = setTimeout(() => {
        timedOut = true;
        logs.push(`[error] docker build timed out after ${timeoutMs}ms`);
        child.kill('SIGTERM');
        setTimeout(() => {
          if (!settled) {
            child.kill('SIGKILL');
          }
        }, 5_000).unref();
      }, timeoutMs);
    }

    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');

    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
      appendLogChunks(logs, chunk, 'stdout', deploymentId);
    });

    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
      appendLogChunks(logs, chunk, 'stderr', deploymentId);
    });

    child.on('error', (error) => {
      const message =
        error.message.includes('ENOENT')
          ? 'Docker CLI not found. Install Docker and ensure `docker` is on PATH.'
          : error.message;
      logs.push(`[error] ${message}`);
      deploymentLog.write({
        deploymentId,
        source: 'DOCKER',
        level: 'ERROR',
        message,
      });
      finish(1);
    });

    child.on('close', (code) => {
      finish(timedOut ? 124 : code ?? 1);
    });
  });
}

function appendLogChunks(
  logs: string[],
  chunk: string,
  stream: 'stdout' | 'stderr',
  deploymentId: string,
): void {
  const lines = chunk.split(/\r?\n/);
  for (const line of lines) {
    if (line.length === 0) {
      continue;
    }
    logs.push(`[${stream}] ${line}`);
    deploymentLog.write({
      deploymentId,
      source: 'DOCKER',
      level: stream === 'stderr' ? 'WARNING' : 'INFO',
      message: line,
    });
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

function diagnosePackageManagerBuildFailure(
  dockerError: string,
  input: DockerBuildInput,
): string {
  const binary = missingPackageManagerBinary(dockerError);
  if (!binary) {
    return dockerError;
  }

  return describeMissingBinaryFailure({
    packageManager: input.packageManager ?? binary,
    packageManagerVersion: input.packageManagerVersion ?? null,
    packageManagerProvisioning: input.packageManagerProvisioning ?? 'none',
    provisionCommands: input.provisionCommands ?? [],
    dockerError,
  });
}

function missingPackageManagerBinary(error: string): 'pnpm' | 'yarn' | 'bun' | null {
  const fromShell = error.match(/\/bin\/sh:\s+(\S+):\s+not found/i);
  const candidate = fromShell?.[1] ?? error.match(/\b(pnpm|yarn|bun):\s+not found/i)?.[1];
  if (candidate === 'pnpm' || candidate === 'yarn' || candidate === 'bun') {
    return candidate;
  }
  return null;
}

async function assertPathExists(target: string, label: string): Promise<void> {
  try {
    await fs.access(target);
  } catch {
    throw new Error(`${label} does not exist: ${target}`);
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
