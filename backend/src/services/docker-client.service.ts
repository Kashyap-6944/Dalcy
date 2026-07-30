/**
 * Docker client service.
 *
 * Owns all Docker CLI process execution behind a typed, reusable API.
 * Commands use spawn() so stdout/stderr can be streamed in future milestones.
 */
import { spawn } from 'node:child_process';

export type DockerCommandResult = {
  exitCode: number;
  stdout: string;
  stderr: string;
  logs: string[];
};

export type DockerBuildImageInput = {
  imageName: string;
  dockerfilePath: string;
  contextPath: string;
};

export type DockerRunContainerInput = {
  containerName: string;
  imageName: string;
  hostPort: number;
  containerPort: number;
  environment?: Record<string, string>;
};

export type DockerContainerInspection = {
  id: string;
  name: string;
  status: string;
  running: boolean;
  startedAt: string;
  exitCode: number;
  error: string;
};

/**
 * Typed façade over the local Docker CLI.
 */
export class DockerClientService {
  buildImage(input: DockerBuildImageInput): Promise<DockerCommandResult> {
    return this.spawnDocker([
      'build',
      '-t',
      input.imageName,
      '-f',
      input.dockerfilePath,
      input.contextPath,
    ]);
  }

  runContainer(input: DockerRunContainerInput): Promise<DockerCommandResult> {
    const args = [
      'run',
      '-d',
      '--name',
      input.containerName,
      '-p',
      `${input.hostPort}:${input.containerPort}`,
    ];

    for (const [key, value] of Object.entries(input.environment ?? {})) {
      args.push('-e', `${key}=${value}`);
    }

    args.push(input.imageName);
    return this.spawnDocker(args);
  }

  async inspectContainer(containerNameOrId: string): Promise<DockerContainerInspection | null> {
    const result = await this.spawnDocker(['inspect', containerNameOrId]);

    if (result.exitCode !== 0) {
      return null;
    }

    try {
      const inspections = JSON.parse(result.stdout) as Array<{
        Id: string;
        Name: string;
        State: {
          Status: string;
          Running: boolean;
          StartedAt: string;
          ExitCode: number;
          Error: string;
        };
      }>;
      const inspection = inspections[0];

      if (!inspection) {
        return null;
      }

      return {
        id: inspection.Id,
        name: inspection.Name.replace(/^\//, ''),
        status: inspection.State.Status,
        running: inspection.State.Running,
        startedAt: inspection.State.StartedAt,
        exitCode: inspection.State.ExitCode,
        error: inspection.State.Error,
      };
    } catch {
      return null;
    }
  }

  stopContainer(containerNameOrId: string): Promise<DockerCommandResult> {
    return this.spawnDocker(['stop', containerNameOrId]);
  }

  startContainer(containerNameOrId: string): Promise<DockerCommandResult> {
    return this.spawnDocker(['start', containerNameOrId]);
  }

  removeContainer(containerNameOrId: string): Promise<DockerCommandResult> {
    return this.spawnDocker(['rm', containerNameOrId]);
  }

  async containerExists(containerNameOrId: string): Promise<boolean> {
    const result = await this.spawnDocker(['inspect', containerNameOrId]);
    return result.exitCode === 0;
  }

  async imageExists(imageName: string): Promise<boolean> {
    const result = await this.spawnDocker(['image', 'inspect', imageName]);
    return result.exitCode === 0;
  }

  getContainerLogs(containerNameOrId: string): Promise<DockerCommandResult> {
    return this.spawnDocker(['logs', containerNameOrId]);
  }

  /**
   * The only method in the runtime layer that starts Docker CLI processes.
   */
  private spawnDocker(args: string[]): Promise<DockerCommandResult> {
    return new Promise((resolve) => {
      const child = spawn('docker', args, {
        windowsHide: true,
        env: process.env,
      });
      const logs: string[] = [];
      let stdout = '';
      let stderr = '';
      let settled = false;

      child.stdout.setEncoding('utf8');
      child.stderr.setEncoding('utf8');

      child.stdout.on('data', (chunk: string) => {
        stdout += chunk;
        appendLogLines(logs, chunk, 'stdout');
      });

      child.stderr.on('data', (chunk: string) => {
        stderr += chunk;
        appendLogLines(logs, chunk, 'stderr');
      });

      child.on('error', (error) => {
        if (settled) {
          return;
        }

        settled = true;
        const message = error.message.includes('ENOENT')
          ? 'Docker CLI not found. Install Docker and ensure `docker` is on PATH.'
          : error.message;
        logs.push(`[error] ${message}`);
        resolve({ exitCode: 1, stdout, stderr: stderr || message, logs });
      });

      child.on('close', (code) => {
        if (settled) {
          return;
        }

        settled = true;
        resolve({
          exitCode: code ?? 1,
          stdout,
          stderr,
          logs,
        });
      });
    });
  }
}

export const dockerClient = new DockerClientService();

function appendLogLines(
  logs: string[],
  chunk: string,
  stream: 'stdout' | 'stderr',
): void {
  for (const line of chunk.split(/\r?\n/)) {
    if (line.length > 0) {
      logs.push(`[${stream}] ${line}`);
    }
  }
}
