/**
 * Persistence bootstrap: migrate → seed plans → seed development user → hydrate caches
 * → reserve ports from recovered RUNNING deployments.
 */
import fs from 'node:fs/promises';
import { isDatabaseConfigured, markPersistenceReady } from './pool';
import { runMigrations } from './migrate';
import { env } from '../config/env';
import { applyAdminBootstrap } from '../identity/admin-bootstrap';
import { seedDevelopmentUser } from '../identity/user-identity.service';
import { activityRepository } from './repositories/activity.repository';
import { deploymentRepository } from './repositories/deployment.repository';
import { logRepository } from './repositories/log.repository';
import { planRepository } from './repositories/plan.repository';
import { projectRepository } from './repositories/project.repository';
import { deploymentActivity } from '../services/deployment-activity.service';
import { deploymentLog } from '../services/deployment-log.service';
import { deploymentRegistry } from '../services/deployment-registry.service';
import { portAllocator } from '../services/port-allocator.service';
import { projectRegistry } from '../services/project-registry.service';

export type PersistenceBootstrapResult = {
  migrations: string[];
  projectCount: number;
  deploymentCount: number;
  reservedPorts: number;
};

export async function initializePersistence(): Promise<PersistenceBootstrapResult> {
  if (!isDatabaseConfigured()) {
    throw new Error(
      'DATABASE_URL is required to start the Publy API. See backend/.env.example.',
    );
  }

  if (env.isProduction && !process.env.SESSION_SECRET?.trim()) {
    throw new Error('SESSION_SECRET is required in production.');
  }

  await fs.mkdir(env.uploadsDir, { recursive: true });
  await fs.mkdir(env.generatedDir, { recursive: true });

  const migrations = await runMigrations();
  await planRepository.seedCatalog();
  if (env.seedDevUser) {
    await seedDevelopmentUser();
  }
  await applyAdminBootstrap(env.adminBootstrapEmail);
  markPersistenceReady();

  const [projects, deployments, activities, logs] = await Promise.all([
    projectRepository.list(),
    deploymentRepository.list(),
    activityRepository.listAll(),
    logRepository.listAll(),
  ]);

  deploymentRegistry.hydrate(deployments);

  const counters = new Map<string, number>();
  for (const project of projects) {
    counters.set(project.projectId, project.lastDeploymentNumber);
  }
  projectRegistry.hydrate(projects, counters);

  deploymentActivity.hydrate(activities);
  deploymentLog.hydrate(logs);

  let reservedPorts = 0;
  for (const deployment of deployments) {
    if (deployment.status === 'RUNNING' && deployment.hostPort !== null) {
      portAllocator.reserve(deployment.hostPort);
      reservedPorts += 1;
    }
  }

  return {
    migrations,
    projectCount: projects.length,
    deploymentCount: deployments.length,
    reservedPorts,
  };
}

export async function flushPersistence(): Promise<void> {
  await Promise.all([deploymentActivity.flush(), deploymentLog.flush()]);
}
