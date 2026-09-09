/**
 * Health routes.
 *
 * GET /health — process liveness. The Node process is up. Does not check
 *               PostgreSQL, storage, or Docker. Stays 200 during dependency
 *               outages so a crash can be distinguished from an unhealthy app.
 *
 * GET /ready  — traffic readiness. PostgreSQL answers SELECT 1, upload and
 *               generated directories are writable, and persistence has
 *               finished hydrating in-memory registries. Does not scan Docker
 *               or list containers.
 *
 * Orchestrators and Compose should use /ready for traffic. Caddy/web probes
 * may use /health for process liveness.
 */
import { Router, type Request, type Response } from 'express';
import { env } from '../config/env';
import { pingDatabase } from '../db/health';
import { isPersistenceEnabled } from '../db/pool';
import { pingStorage } from '../health/storage-health';

const healthRouter: Router = Router();

healthRouter.get('/health', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: env.serviceName,
    version: env.version,
  });
});

healthRouter.get('/ready', async (_req: Request, res: Response) => {
  try {
    const database = await pingDatabase();
    const storage = await pingStorage();
    const registry = isPersistenceEnabled();

    if (!database.ok || !storage.ok || !registry) {
      res.status(503).json({
        status: 'unavailable',
        service: env.serviceName,
        version: env.version,
        database: database.ok ? 'up' : database.reason,
        storage: storage.ok ? 'up' : storage.reason,
        registry: registry ? 'up' : 'not_initialized',
      });
      return;
    }

    res.status(200).json({
      status: 'ok',
      service: env.serviceName,
      version: env.version,
      database: 'up',
      storage: 'up',
      registry: 'up',
    });
  } catch {
    res.status(503).json({
      status: 'unavailable',
      service: env.serviceName,
      version: env.version,
      database: 'unreachable',
      storage: 'unknown',
      registry: isPersistenceEnabled() ? 'up' : 'not_initialized',
    });
  }
});

export default healthRouter;
