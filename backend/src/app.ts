/**
 * Express application factory.
 *
 * Builds and configures the reusable HTTP app without binding a port.
 * Keeps transport concerns (listen) out of the application graph so tests
 * and future workers can import the same app instance.
 */
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import deployRouter from './routes/deploy.route';
import healthRouter from './routes/health.route';
import uploadRouter from './routes/upload.route';

/**
 * Creates a configured Express application.
 *
 * Extension points for later milestones:
 * - middleware/   — request logging, auth, validation
 * - routes/       — proxy / runtime control planes
 * - controllers/  — HTTP adapters over domain services
 * - services/     — runtime manager, reverse proxy
 */
export function createApp(): Express {
  const app = express();

  app.use(express.json());

  app.use('/health', healthRouter);
  app.use('/upload', uploadRouter);
  app.use('/deploy', deployRouter);

  // Last-resort JSON error boundary so uncaught middleware errors never crash the process.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    console.error('Unhandled request error', err);

    if (res.headersSent) {
      return;
    }

    res.status(500).json({
      success: false,
      error: 'Internal server error.',
    });
  });

  return app;
}
