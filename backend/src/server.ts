/**
 * HTTP process entrypoint.
 *
 * Boots persistence, then the Express app, then Docker reconciliation.
 * Application wiring lives in app.ts.
 */
import { handleAppProxyUpgrade } from './controllers/app-proxy.controller';
import { createApp } from './app';
import { env } from './config/env';
import { redactUnknown } from './config/redact';
import { initializePersistence } from './db/bootstrap';
import { ensureRuntimeNetwork } from './services/docker-network.service';
import { reconcileDockerState } from './services/docker-reconciler.service';

async function main(): Promise<void> {
  const persistence = await initializePersistence();
  console.log(
    `Persistence ready (${persistence.projectCount} project(s), ${persistence.deploymentCount} deployment(s), ${persistence.reservedPorts} port(s) reserved).`,
  );

  const runtimeNetworkReady = await ensureRuntimeNetwork();
  if (runtimeNetworkReady) {
    console.log(`Docker runtime network ready (${env.runtimeNetwork}).`);
  } else {
    console.warn(
      `Docker runtime network "${env.runtimeNetwork}" is not available yet. Publishing will fail until Docker is reachable.`,
    );
  }

  const app = createApp();

  const server = app.listen(env.port, () => {
    console.log(
      `${env.serviceName} v${env.version} listening on port ${env.port} (${env.publyEnv})`,
    );

    void reconcileDockerState()
      .then(({ adopted, confirmed }) => {
        if (adopted > 0 || confirmed > 0) {
          console.log(
            `Docker reconciliation: confirmed ${confirmed} known container(s), adopted ${adopted} unknown container(s).`,
          );
        }
      })
      .catch((error: unknown) => {
        console.error(
          'Docker state reconciliation failed:',
          redactUnknown(error),
        );
      });
  });

  server.on('upgrade', handleAppProxyUpgrade);
}

main().catch((error: unknown) => {
  console.error('Failed to start Publy API:', redactUnknown(error));
  process.exit(1);
});
