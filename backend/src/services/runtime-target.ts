/**
 * How the API reaches a user application container.
 *
 * Public browsers never use this origin — they go through /p/<slug>.
 * This is only the internal hop from Publy's proxy / health probe.
 */
import { env } from '../config/env';

export type RuntimeTargetInput = {
  containerName?: string | null;
  hostPort?: number | null;
  containerPort?: number | null;
};

/**
 * Internal HTTP origin for a running user container.
 * loopback: published host port on runtimeProxyHost (default 127.0.0.1)
 * network: Docker DNS name on PUBLY_RUNTIME_NETWORK
 */
export function resolveRuntimeHttpOrigin(input: RuntimeTargetInput): string | null {
  if (env.runtimeProxyMode === 'network') {
    const name = input.containerName?.trim();
    const port = input.containerPort;
    if (name && port && Number.isInteger(port) && port > 0) {
      return `http://${name}:${port}`;
    }
  }

  const hostPort = input.hostPort;
  if (!hostPort || !Number.isInteger(hostPort) || hostPort <= 0) {
    return null;
  }

  return `http://${env.runtimeProxyHost}:${hostPort}`;
}
