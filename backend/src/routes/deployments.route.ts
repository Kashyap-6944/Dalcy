/**
 * Deployment collection route.
 *
 * Exposes the in-memory registry collection for the future Dashboard and CLI.
 */
import { Router } from 'express';
import { listDeployments } from '../controllers/deployment-management.controller';

const deploymentsRouter: Router = Router();

/** GET / — return every registry record. */
deploymentsRouter.get('/', listDeployments);

export default deploymentsRouter;
