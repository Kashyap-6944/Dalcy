import { Router } from 'express';
import { listDeploymentActivity } from '../controllers/deployment-activity.controller';

const deploymentActivityRouter: Router = Router();

deploymentActivityRouter.get(
  '/deploy/:deploymentId/activity',
  listDeploymentActivity,
);

export default deploymentActivityRouter;
