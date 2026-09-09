import { closePool } from './pool';
import { initializePersistence } from './bootstrap';

async function main(): Promise<void> {
  const result = await initializePersistence();
  console.log(
    `Database ready. migrations=${result.migrations.join(',') || 'none'} projects=${result.projectCount} deployments=${result.deploymentCount}`,
  );
  await closePool();
}

main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
