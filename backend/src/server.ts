/**
 * HTTP process entrypoint.
 *
 * Boots the Express app and binds it to the configured PORT.
 * This file owns process lifecycle only — application wiring lives in app.ts.
 */
import { createApp } from './app';
import { env } from './config/env';

const app = createApp();

app.listen(env.port, () => {
  console.log(`${env.serviceName} v${env.version} listening on port ${env.port}`);
});
