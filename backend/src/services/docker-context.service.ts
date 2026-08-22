/**
 * Docker build-context preparation.
 *
 * Sanitizes the extracted project with the shared packaging policy, writes
 * a deployment .dockerignore, and logs context metrics before `docker build`.
 * Never assumes the upload archive was already cleaned by the CLI.
 */
import { deploymentLog } from './deployment-log.service';
import {
  formatByteSize,
  sanitizeProjectTree,
  writeDeploymentDockerignore,
  type SanitizationResult,
} from './packaging-exclusions.service';
import type { RuntimePlan } from './runtime-planner.service';

export type PrepareBuildContextInput = {
  deploymentId: string;
  projectPath: string;
  runtimePlan?: RuntimePlan | null;
  /**
   * Counts captured at extraction time (before this stage may have already
   * cleaned the tree). Prefer these for the "Excluded N files" log line.
   */
  priorSanitization?: SanitizationResult | null;
};

export type PreparedBuildContext = SanitizationResult & {
  dockerignore: string;
};

export async function prepareDeploymentBuildContext(
  input: PrepareBuildContextInput,
): Promise<PreparedBuildContext> {
  const debug = isPackagingDebugEnabled();
  const result = await sanitizeProjectTree(input.projectPath, {
    collectExcludedPaths: debug,
  });
  const dockerignore = await writeDeploymentDockerignore(
    input.projectPath,
    result.contextualIgnorePaths,
  );

  const reported =
    input.priorSanitization &&
    input.priorSanitization.excludedFileCount >= result.excludedFileCount
      ? {
          ...input.priorSanitization,
          includedBytes: result.includedBytes || input.priorSanitization.includedBytes,
          includedFileCount:
            result.includedFileCount || input.priorSanitization.includedFileCount,
        }
      : result;

  logBuildContext(input, reported, debug ? result.excludedPaths : undefined);

  return {
    ...reported,
    dockerignore,
  };
}

function logBuildContext(
  input: PrepareBuildContextInput,
  result: SanitizationResult,
  excludedPaths: string[] | undefined,
): void {
  const plan = input.runtimePlan;
  const manager = plan?.packageManager ?? 'unknown';
  const version = plan?.packageManagerVersion;
  const managerLabel = version ? `${manager}@${version}` : manager;
  const provisioning = plan?.packageManagerProvisioning ?? 'none';
  const ciMode = plan?.runtime === 'node' ? 'enabled' : 'n/a';

  const messages = [
    'Packaging deployment context',
    `Excluded ${result.excludedFileCount.toLocaleString('en-US')} generated/development files`,
    `Included ${result.includedFileCount.toLocaleString('en-US')} application files`,
    `Build context: ${formatByteSize(result.includedBytes)}`,
    `Package manager: ${managerLabel}`,
    `Provisioning: ${provisioning}`,
    `CI mode: ${ciMode}`,
  ];

  for (const message of messages) {
    deploymentLog.write({
      deploymentId: input.deploymentId,
      source: 'DOCKER',
      level: 'INFO',
      message,
    });
  }

  if (!excludedPaths?.length) {
    return;
  }

  for (const relative of excludedPaths) {
    deploymentLog.write({
      deploymentId: input.deploymentId,
      source: 'DOCKER',
      level: 'INFO',
      message: `Excluded file: ${relative}`,
    });
  }
}

function isPackagingDebugEnabled(): boolean {
  const value = process.env.PUBLY_DEBUG_PACKAGING ?? process.env.PUBLY_DEBUG;
  return value === '1' || value === 'true';
}
