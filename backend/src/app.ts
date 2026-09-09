/**
 * Express application factory.
 *
 * Builds and configures the reusable HTTP app without binding a port.
 * Keeps transport concerns (listen) out of the application graph so tests
 * and future workers can import the same app instance.
 */
import express, { type Express, type NextFunction, type Request, type Response } from 'express';
import appProxyRouter from './routes/app-proxy.route';
import authRouter from './routes/auth.route';
import deploymentActivityRouter from './routes/deployment-activity.route';
import deploymentLogRouter from './routes/deployment-log.route';
import deployRouter from './routes/deploy.route';
import deploymentsRouter from './routes/deployments.route';
import healthRouter from './routes/health.route';
import projectRouter from './routes/project.route';
import shareRouter from './routes/share.route';
import accountRouter from './routes/account.route';
import adminRouter from './routes/admin.route';
import plansRouter from './routes/plans.route';
import uploadRouter from './routes/upload.route';
import { UnauthenticatedError } from './identity/current-user.context';
import {
  attachSession,
  corsCredentials,
  requireAdmin,
  requireAuth,
} from './middleware/auth.middleware';
import { deploymentLog } from './services/deployment-log.service';

/**
 * Creates a configured Express application.
 */
export function createApp(): Express {
  const app = express();
  // Caddy (or any TLS reverse proxy) sets X-Forwarded-*.
  app.set('trust proxy', 1);

  app.use(corsCredentials);

  // Application edge must stream raw bodies — mount before express.json().
  // `/proxy/:project` and `/proxy/:project/*` both hit the same streaming proxy.
  app.use('/proxy/:project', appProxyRouter);

  app.use(express.json());

  app.use(healthRouter);
  app.use(attachSession);
  app.use('/auth', authRouter);
  app.use('/api/v1/auth', authRouter);
  app.use(shareRouter);
  app.use('/api/v1', shareRouter);
  app.use(plansRouter);
  app.use('/api/v1', plansRouter);

  app.use('/admin', requireAuth, requireAdmin, adminRouter);
  app.use('/api/v1/admin', requireAuth, requireAdmin, adminRouter);

  app.use('/upload', requireAuth, uploadRouter);
  app.use(requireAuth, accountRouter);
  app.use('/api/v1', requireAuth, accountRouter);
  app.use(requireAuth, deploymentActivityRouter);
  app.use(requireAuth, deploymentLogRouter);
  app.use(requireAuth, projectRouter);
  app.use('/api/v1', requireAuth, deploymentActivityRouter);
  app.use('/api/v1', requireAuth, deploymentLogRouter);
  app.use('/api/v1', requireAuth, projectRouter);
  app.use('/deploy', requireAuth, deployRouter);
  app.use('/deployments', requireAuth, deploymentsRouter);

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof UnauthenticatedError) {
      res.status(401).json({
        success: false,
        code: err.code,
        error: err.message,
      });
      return;
    }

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
