import { randomUUID } from 'node:crypto';

export const deploymentLogSources = [
  'SYSTEM',
  'UPLOAD',
  'ANALYZER',
  'PLANNER',
  'DOCKER',
  'CONTAINER',
  'APPLICATION',
] as const;

export type DeploymentLogSource = (typeof deploymentLogSources)[number];
export type DeploymentLogLevel = 'INFO' | 'SUCCESS' | 'WARNING' | 'ERROR';

export type DeploymentLog = {
  id: string;
  deploymentId: string;
  timestamp: string;
  source: DeploymentLogSource;
  level: DeploymentLogLevel;
  message: string;
};

export type WriteDeploymentLogInput = Omit<
  DeploymentLog,
  'id' | 'timestamp'
>;

/**
 * Process-local append-only deployment output store.
 *
 * This service is deliberately independent from lifecycle activities: callers
 * can emit many diagnostic lines without creating user-facing activity events.
 */
export class DeploymentLogService {
  private readonly logs = new Map<string, DeploymentLog[]>();

  write(input: WriteDeploymentLogInput): DeploymentLog {
    const entry: DeploymentLog = {
      id: randomUUID(),
      deploymentId: input.deploymentId,
      timestamp: new Date().toISOString(),
      source: input.source,
      level: input.level,
      message: input.message,
    };

    const deploymentLogs = this.logs.get(input.deploymentId) ?? [];
    deploymentLogs.push(entry);
    this.logs.set(input.deploymentId, deploymentLogs);

    return { ...entry };
  }

  list(deploymentId: string): DeploymentLog[] {
    return (this.logs.get(deploymentId) ?? []).map((entry) => ({ ...entry }));
  }
}

export const deploymentLog = new DeploymentLogService();

export function writeOutputLines(
  deploymentId: string,
  source: DeploymentLogSource,
  output: string,
  level: DeploymentLogLevel,
): void {
  for (const line of output.split(/\r?\n/)) {
    const message = line.trimEnd();
    if (message) {
      deploymentLog.write({ deploymentId, source, level, message });
    }
  }
}
