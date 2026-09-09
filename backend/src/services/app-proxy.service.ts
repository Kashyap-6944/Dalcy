/**
 * Application reverse-proxy resolver.
 *
 * Maps a permanent project slug to the hostPort of its latest RUNNING
 * deployment. The browser never sees Docker ports — Publy is the public edge.
 * WebSocket upgrades use this same mapping; callers cannot supply a host/port.
 */
import type { Socket } from 'node:net';
import { deploymentRegistry } from './deployment-registry.service';
import { projectRegistry } from './project-registry.service';
import { resolveRuntimeHttpOrigin } from './runtime-target';

export type AppProxyTarget =
  | {
      ok: true;
      projectSlug: string;
      deploymentId: string;
      hostPort: number;
      targetOrigin: string;
    }
  | {
      ok: false;
      statusCode: 404 | 503;
      error: string;
      code: 'PROJECT_NOT_FOUND' | 'NOT_RUNNING' | 'NO_PORT';
    };

export type ProxyUpgradePath = {
  slug: string;
  /** Path + query the container should see (Publy `/proxy/<slug>` prefix stripped). */
  upstreamPath: string;
};

const socketsByDeployment = new Map<string, Set<Socket>>();

/**
 * Parse `/proxy/<slug>/...` from a raw HTTP upgrade URL.
 * Returns null when the request is not an application-proxy upgrade.
 */
export function parseProxyUpgradePath(
  url: string | undefined,
): ProxyUpgradePath | null {
  if (!url) return null;

  let parsed: URL;
  try {
    parsed = new URL(url, 'http://127.0.0.1');
  } catch {
    return null;
  }

  const match = parsed.pathname.match(/^\/proxy\/([^/]+)(.*)$/);
  if (!match) return null;

  const slug = decodeURIComponent(match[1] ?? '').trim().toLowerCase();
  if (!slug) return null;

  const rest = match[2] && match[2].length > 0 ? match[2] : '/';
  return {
    slug,
    upstreamPath: `${rest}${parsed.search}`,
  };
}

export class AppProxyService {
  /**
   * Resolve `/proxy/:project` → `http://127.0.0.1:<hostPort>`.
   * Prefers the project's latest successful deployment when it is RUNNING;
   * otherwise falls back to any RUNNING deployment for that project.
   */
  resolve(projectSlug: string): AppProxyTarget {
    const slug = projectSlug.trim().toLowerCase();

    if (!slug) {
      return {
        ok: false,
        statusCode: 404,
        error: 'Project not found.',
        code: 'PROJECT_NOT_FOUND',
      };
    }

    const project = projectRegistry.getByShareSlug(slug);

    if (!project) {
      return {
        ok: false,
        statusCode: 404,
        error: `Project "${slug}" not found.`,
        code: 'PROJECT_NOT_FOUND',
      };
    }

    const live =
      resolveRunningDeployment(project.latestSuccessfulDeploymentId) ??
      projectRegistry
        .listDeployments(project.projectId)
        .map((deployment) => resolveRunningDeployment(deployment.deploymentId))
        .find((candidate) => candidate !== null) ??
      null;

    if (!live) {
      return {
        ok: false,
        statusCode: 503,
        error: `Project "${slug}" is not running.`,
        code: 'NOT_RUNNING',
      };
    }

    if (!live.hostPort) {
      return {
        ok: false,
        statusCode: 503,
        error: `Project "${slug}" has no published port.`,
        code: 'NO_PORT',
      };
    }

    const targetOrigin = resolveRuntimeHttpOrigin({
      containerName: live.containerName,
      hostPort: live.hostPort,
      containerPort: live.runtimeSnapshot?.exposedPort ?? null,
    });

    if (!targetOrigin) {
      return {
        ok: false,
        statusCode: 503,
        error: `Project "${slug}" has no published port.`,
        code: 'NO_PORT',
      };
    }

    return {
      ok: true,
      projectSlug: project.shareSlug,
      deploymentId: live.deploymentId,
      hostPort: live.hostPort,
      targetOrigin,
    };
  }

  trackSocket(deploymentId: string, socket: Socket): void {
    let sockets = socketsByDeployment.get(deploymentId);
    if (!sockets) {
      sockets = new Set();
      socketsByDeployment.set(deploymentId, sockets);
    }
    sockets.add(socket);

    const forget = () => {
      sockets?.delete(socket);
      if (sockets && sockets.size === 0) {
        socketsByDeployment.delete(deploymentId);
      }
    };

    socket.once('close', forget);
    socket.once('end', forget);
    socket.once('error', forget);
  }

  closeSockets(deploymentId: string): void {
    const sockets = socketsByDeployment.get(deploymentId);
    if (!sockets) return;

    for (const socket of sockets) {
      try {
        socket.destroy();
      } catch {
        // Already closed.
      }
    }

    socketsByDeployment.delete(deploymentId);
  }
}

function resolveRunningDeployment(deploymentId: string | null) {
  if (!deploymentId) return null;
  const deployment = deploymentRegistry.get(deploymentId);
  if (!deployment || deployment.status !== 'RUNNING') return null;
  return deployment;
}

export const appProxyService = new AppProxyService();
