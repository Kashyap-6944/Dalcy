/**
 * Docker client service.
 *
 * Owns all Docker CLI process execution behind a typed, reusable API.
 * Commands use spawn() so stdout/stderr can be streamed in future milestones.
 */
import { spawn } from 'node:child_process';
import { env } from '../config/env';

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
  /** Container labels, used to rediscover Publy containers after restarts. */
  labels?: Record<string, string>;
  memoryLimit?: string;
  cpuLimit?: string;
};

export type DockerContainerInspection = {
  id: string;
  name: string;
  status: string;
  running: boolean;
  startedAt: string;
  exitCode: number;
  error: string;
  imageName: string;
  labels: Record<string, string>;
  /** First published host port, when the container maps one. */
  hostPort: number | null;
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

  /**
   * Creates a bridge network if it does not already exist.
   * Returns true when the network is usable.
   */
  async ensureNetwork(networkName: string): Promise<boolean> {
    const inspect = await this.spawnDocker(['network', 'inspect', networkName]);
    if (inspect.exitCode === 0) {
      return true;
    }

    const created = await this.spawnDocker([
      'network',
      'create',
      '--driver',
      'bridge',
      '--label',
      'publy.role=runtime',
      networkName,
    ]);

    if (created.exitCode === 0) {
      return true;
    }

    const alreadyExists = /already exists/i.test(
      `${created.stderr}\n${created.stdout}`,
    );
    return alreadyExists;
  }

  runContainer(input: DockerRunContainerInput): Promise<DockerCommandResult> {
    const publish = `${env.runtimeBind}:${input.hostPort}:${input.containerPort}`;
    const args = [
      'run',
      '-d',
      '--name',
      input.containerName,
      '--network',
      env.runtimeNetwork,
      '-p',
      publish,
      '--memory',
      input.memoryLimit ?? env.runtimeMemoryLimit,
      '--cpus',
      input.cpuLimit ?? env.runtimeCpuLimit,
    ];

    for (const [key, value] of Object.entries(input.environment ?? {})) {
      args.push('-e', `${key}=${value}`);
    }

    for (const [key, value] of Object.entries(input.labels ?? {})) {
      args.push('--label', `${key}=${value}`);
    }

    args.push(input.imageName);
    return this.spawnDocker(args);
  }

  /**
   * Lists container names (any state) whose name contains `nameFilter`.
   */
  async listContainerNames(nameFilter: string): Promise<string[]> {
    const result = await this.spawnDocker([
      'ps',
      '-a',
      '--filter',
      `name=${nameFilter}`,
      '--format',
      '{{.Names}}',
    ]);

    if (result.exitCode !== 0) {
      return [];
    }

    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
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
        Config?: {
          Image?: string;
          Labels?: Record<string, string> | null;
        };
        HostConfig?: {
          PortBindings?: Record<
            string,
            Array<{ HostIp?: string; HostPort?: string }> | null
          > | null;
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
        imageName: inspection.Config?.Image ?? '',
        labels: inspection.Config?.Labels ?? {},
        hostPort: extractHostPort(inspection.HostConfig?.PortBindings),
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

  removeImage(imageName: string): Promise<DockerCommandResult> {
    return this.spawnDocker(['image', 'rm', '-f', imageName]);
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

function extractHostPort(
  portBindings:
    | Record<string, Array<{ HostIp?: string; HostPort?: string }> | null>
    | null
    | undefined,
): number | null {
  for (const bindings of Object.values(portBindings ?? {})) {
    for (const binding of bindings ?? []) {
      const port = Number.parseInt(binding.HostPort ?? '', 10);

      if (Number.isInteger(port) && port > 0) {
        return port;
      }
    }
  }

  return null;
}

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
