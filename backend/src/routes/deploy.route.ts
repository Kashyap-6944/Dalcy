/**
 * Deploy route.
 *
 * Responsibility: wire deploy HTTP paths. Mounted at /deploy by the Express app.
 */
import { Router } from 'express';
import { deployProject } from '../controllers/deploy.controller';
import {
  deleteDeployment,
  getDeploymentRecord,
  restartDeployment,
  stopDeployment,
} from '../controllers/deployment-management.controller';

const deployRouter: Router = Router();

/**
 * POST /:deploymentId/run
 * Runs the complete orchestrated pipeline, including container startup.
 */
deployRouter.post('/:deploymentId/run', deployProject);

/** Read and manage one deployment. */
deployRouter.get('/:deploymentId', getDeploymentRecord);
deployRouter.post('/:deploymentId/stop', stopDeployment);
deployRouter.post('/:deploymentId/restart', restartDeployment);
deployRouter.delete('/:deploymentId', deleteDeployment);

/**
 * POST /:deploymentId
 * Full deploy pipeline for an uploaded project.
 */
deployRouter.post('/:deploymentId', deployProject);

export default deployRouter;
