/**
 * Temporary Publy artifact cleanup.
 *
 * Persistent: PostgreSQL deployment/activity/log rows.
 * Temporary: upload extract trees, generated Dockerfiles, failed images,
 *            stopped publy-{uuid} containers.
 *
 * Never runs `docker system prune`. Never touches compose services
 * (publy-api, publy-web, publy-postgres, publy-caddy) or unrelated images.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';
import { dockerClient } from './docker-client.service';
import { deploymentLog } from './deployment-log.service';

const DEPLOYMENT_NAME =
  /^publy-([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

const PROTECTED_NAMES = new Set([
  'publy-api',
  'publy-web',
  'publy-postgres',
  'publy-caddy',
]);

export type ArtifactCleanupInput = {
  deploymentId: string;
  removeImage?: boolean;
  removeWorkspace?: boolean;
  removeContainer?: boolean;
};

export async function cleanupDeploymentArtifacts(
  input: ArtifactCleanupInput,
): Promise<void> {
  const id = input.deploymentId.trim();
  if (!id || !/^[A-Za-z0-9._-]+$/.test(id)) {
    return;
  }

  const containerName = `publy-${id}`;
  const imageName = `publy-${id}`;

  if (input.removeContainer !== false) {
    try {
      if (await dockerClient.containerExists(containerName)) {
        const inspection = await dockerClient.inspectContainer(containerName);
        if (inspection?.running) {
          await dockerClient.stopContainer(containerName);
        }
        await dockerClient.removeContainer(containerName);
        note(id, `Removed temporary container ${containerName}.`);
      }
    } catch {
      // Best-effort. Logs remain in PostgreSQL.
    }
  }

  if (input.removeImage) {
    try {
      if (await dockerClient.imageExists(imageName)) {
        await dockerClient.removeImage(imageName);
        note(id, `Removed temporary image ${imageName}.`);
      }
    } catch {
      // Image may still be referenced; operator cleanup can retry.
    }
  }

  if (input.removeWorkspace) {
    await rmQuiet(path.join(env.uploadsDir, id));
    await rmQuiet(path.join(env.generatedDir, id));
  }
}

export function isPublyAppResourceName(name: string): boolean {
  const trimmed = name.replace(/^\//, '');
  if (PROTECTED_NAMES.has(trimmed)) {
    return false;
  }
  return DEPLOYMENT_NAME.test(trimmed);
}

async function rmQuiet(target: string): Promise<void> {
  await fs.rm(target, { recursive: true, force: true }).catch(() => undefined);
}

function note(deploymentId: string, message: string): void {
  deploymentLog.write({
    deploymentId,
    source: 'SYSTEM',
    level: 'INFO',
    message,
  });
}
