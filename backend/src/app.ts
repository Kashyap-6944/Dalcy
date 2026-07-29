/**
 * Express application factory.
 *
 * Builds and configures the reusable HTTP app without binding a port.
 * Keeps transport concerns (listen) out of the application graph so tests
 * and future workers can import the same app instance.
 */
import express, { type Express } from 'express';
import healthRouter from './routes/health.route';

/**
 * Creates a configured Express application.
 *
 * Extension points for later milestones:
 * - middleware/   — request logging, auth, validation
 * - routes/       — upload, deploy, proxy control planes
 * - controllers/  — HTTP adapters over domain services
 * - services/     — framework detection, builders, runtime manager
 */
export function createApp(): Express {
  const app = express();

  app.use(express.json());

  app.use('/health', healthRouter);

  return app;
}
