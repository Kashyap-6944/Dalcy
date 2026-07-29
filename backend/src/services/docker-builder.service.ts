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

export type DockerBuildInput = {
  deploymentId: string;
  /** Absolute path to uploads/{deploymentId}/project */
  projectPath: string;
  /** Absolute path to generated/{deploymentId}/Dockerfile */
  dockerfilePath: string;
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
      return { success: false, logs, error: message };
    }

    console.log(`Build Started image=${imageName}`);
    console.log(`Dockerfile=${dockerfilePath}`);
    console.log(`Context=${projectPath}`);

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
    );

    const buildDurationMs = Date.now() - startedAt;

    if (buildResult.exitCode !== 0) {
      const error =
        extractLastError(logs) ||
        `Docker build failed with exit code ${buildResult.exitCode}.`;

      console.error(`Build Failed image=${imageName} durationMs=${buildDurationMs}`);

      return {
        success: false,
        logs,
        error,
      };
    }

    const imageIdResult = await runDockerCommand(
      ['image', 'inspect', '--format', '{{.Id}}', imageName],
      logs,
    );

    const imageId =
      imageIdResult.exitCode === 0
        ? imageIdResult.stdout.trim().split(/\r?\n/).filter(Boolean).at(-1) || ''
        : '';

    if (!imageId) {
      return {
        success: false,
        logs,
        error: `Docker build succeeded but image id for "${imageName}" could not be resolved.`,
      };
    }

    console.log('Build Finished');
    console.log(`Duration=${buildDurationMs}ms`);
    console.log(`Image Name=${imageName}`);
    console.log(`Image Id=${imageId}`);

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
};

/**
 * Spawns `docker` with the given args, appending stdout/stderr lines to `logs`.
 * Prefer spawn over exec so output can be streamed to clients in a later milestone.
 */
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
      const message =
        error.message.includes('ENOENT')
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
  const lines = chunk.split(/\r?\n/);
  for (const line of lines) {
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
