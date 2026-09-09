/**
 * Deployment polling service.
 *
 * Polls the registry every two seconds until RUNNING or a terminal failure,
 * with a bounded timeout so the CLI never waits forever.
 */
import {
  publyApi,
  type Deployment,
  type DeploymentStatus,
} from './api.js';
import { getConfig } from './config.js';

export type DeploymentStatusListener = (
  status: DeploymentStatus,
  deployment: Deployment,
) => void;

export async function pollUntilRunning(
  deploymentId: string,
  onStatus?: DeploymentStatusListener,
  signal?: AbortSignal,
): Promise<Deployment> {
  const { pollIntervalMs, pollTimeoutMs } = getConfig();
  const deadline = Date.now() + pollTimeoutMs;
  let previousStatus: DeploymentStatus | undefined;
  let previousQueued = false;

  while (Date.now() < deadline) {
    if (signal?.aborted) {
      throw new Error('Deployment polling cancelled.');
    }

    const deployment = await publyApi.getDeployment(deploymentId);
    const queued = Boolean(deployment.queued);

    if (deployment.status !== previousStatus || queued !== previousQueued) {
      previousStatus = deployment.status;
      previousQueued = queued;
      onStatus?.(deployment.status, deployment);
    }

    if (deployment.status === 'RUNNING') {
      return deployment;
    }

    if (
      deployment.status === 'FAILED' ||
      deployment.status === 'DELETED'
    ) {
      const failure = deployment.failure;
      if (failure) {
        throw new Error(
          [failure.explanation, failure.hint].filter(Boolean).join('\n\n'),
        );
      }
      throw new Error(
        `Deployment ${deploymentId} entered ${deployment.status} state.`,
      );
    }

    await delay(pollIntervalMs, signal);
  }

  throw new Error(
    `Deployment ${deploymentId} did not reach RUNNING before timeout.`,
  );
}

function delay(
  milliseconds: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(resolve, milliseconds);

    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timeout);
        reject(new Error('Deployment polling cancelled.'));
      },
      { once: true },
    );
  });
}
