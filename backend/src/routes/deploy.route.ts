/**
 * Deploy route.
 *
 * Responsibility: wire deploy HTTP paths. Mounted at /deploy by the Express app.
 */
import { Router } from 'express';
import {
  deployProject,
  runDeploymentContainer,
} from '../controllers/deploy.controller';

const deployRouter: Router = Router();

/**
 * POST /:deploymentId/run
 * Runs a previously built image with an allocated host port.
 * Registered before /:deploymentId so "run" is not captured as an id segment.
 */
deployRouter.post('/:deploymentId/run', runDeploymentContainer);

/**
 * POST /:deploymentId
 * Full deploy pipeline for an uploaded project.
 */
deployRouter.post('/:deploymentId', deployProject);

export default deployRouter;
