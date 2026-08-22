/**
 * HTTP process entrypoint.
 *
 * Boots the Express app and binds it to the configured PORT.
 * This file owns process lifecycle only — application wiring lives in app.ts.
 * WebSocket upgrades are attached on the raw Node server (Express does not
 * see HTTP Upgrade events).
 */
import { handleAppProxyUpgrade } from './controllers/app-proxy.controller';
import { createApp } from './app';
import { env } from './config/env';
import { reconcileDockerState } from './services/docker-reconciler.service';

const app = createApp();

const server = app.listen(env.port, () => {
  console.log(`${env.serviceName} v${env.version} listening on port ${env.port}`);

  void reconcileDockerState()
    .then(({ adopted }) => {
      if (adopted > 0) {
        console.log(
          `Recovered ${adopted} deployment(s) from existing Docker containers.`,
        );
      }
    })
    .catch((error: unknown) => {
      console.error('Docker state reconciliation failed:', error);
    });
});

server.on('upgrade', handleAppProxyUpgrade);
