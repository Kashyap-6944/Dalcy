/**
 * Health route.
 *
 * Liveness probe for load balancers, orchestration, and local sanity checks.
 * Mounted under /health by the Express application.
 */
import { Router, type Request, type Response } from 'express';
import { env } from '../config/env';

const healthRouter: Router = Router();

/**
 * GET /
 * Returns process health metadata. No side effects.
 */
healthRouter.get('/', (_req: Request, res: Response) => {
  res.status(200).json({
    status: 'ok',
    service: env.serviceName,
    version: env.version,
  });
});

export default healthRouter;
