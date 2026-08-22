/**
 * Express application factory.
 *
 * Builds and configures the reusable HTTP app without binding a port.
 * Keeps transport concerns (listen) out of the application graph so tests
 * and future workers can import the same app instance.
 */
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import appProxyRouter from './routes/app-proxy.route';
import deploymentActivityRouter from './routes/deployment-activity.route';
import deploymentLogRouter from './routes/deployment-log.route';
import deployRouter from './routes/deploy.route';
import deploymentsRouter from './routes/deployments.route';
import healthRouter from './routes/health.route';
import projectRouter from './routes/project.route';
import shareRouter from './routes/share.route';
import uploadRouter from './routes/upload.route';
import { deploymentLog } from './services/deployment-log.service';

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

  // Application edge must stream raw bodies — mount before express.json().
  // `/proxy/:project` and `/proxy/:project/*` both hit the same streaming proxy.
  app.use('/proxy/:project', appProxyRouter);

  app.use(express.json());

  app.use('/health', healthRouter);
  app.use('/upload', uploadRouter);
  app.use(deploymentActivityRouter);
  app.use(deploymentLogRouter);
  app.use(projectRouter);
  app.use(shareRouter);
  app.use('/api/v1', deploymentActivityRouter);
  app.use('/api/v1', deploymentLogRouter);
  app.use('/api/v1', projectRouter);
  app.use('/api/v1', shareRouter);
  app.use('/deploy', deployRouter);
  app.use('/deployments', deploymentsRouter);

  // Last-resort JSON error boundary so uncaught middleware errors never crash the process.
  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    const deploymentId = readDeploymentIdFromUrl(_req.originalUrl);
    if (deploymentId) {
      deploymentLog.write({
        deploymentId,
        source: 'SYSTEM',
        level: 'ERROR',
        message:
          err instanceof Error ? err.message : 'Unhandled request error.',
      });
    }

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

function readDeploymentIdFromUrl(url: string): string | undefined {
  return url.match(/\/deploy\/([^/?]+)/)?.[1];
}
