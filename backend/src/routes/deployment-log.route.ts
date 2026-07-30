import { Router } from 'express';
import { listDeploymentLogs } from '../controllers/deployment-log.controller';

const deploymentLogRouter: Router = Router();

deploymentLogRouter.get('/deploy/:deploymentId/logs', listDeploymentLogs);

export default deploymentLogRouter;
