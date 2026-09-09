import { Router } from 'express';
import {
  approveUpgradeRequest,
  changeUserPlan,
  getDeployment,
  getOverview,
  getProject,
  getUpgradeRequest,
  getUser,
  listAuditLogs,
  listDeployments,
  listFailures,
  listProjects,
  listUpgradeRequests,
  listUsers,
  rejectUpgradeRequest,
  restartAdminDeployment,
  stopAdminDeployment,
} from '../controllers/admin.controller';

const adminRouter: Router = Router();

adminRouter.get('/overview', getOverview);
adminRouter.get('/users', listUsers);
adminRouter.get('/users/:userId', getUser);
adminRouter.post('/users/:userId/plan', changeUserPlan);
adminRouter.get('/projects', listProjects);
adminRouter.get('/projects/:projectId', getProject);
adminRouter.get('/deployments', listDeployments);
adminRouter.post('/deployments/:deploymentId/stop', stopAdminDeployment);
adminRouter.post('/deployments/:deploymentId/restart', restartAdminDeployment);
adminRouter.get('/deployments/:deploymentId', getDeployment);
adminRouter.get('/failures', listFailures);
adminRouter.get('/upgrade-requests', listUpgradeRequests);
adminRouter.get('/upgrade-requests/:requestId', getUpgradeRequest);
adminRouter.post('/upgrade-requests/:requestId/approve', approveUpgradeRequest);
adminRouter.post('/upgrade-requests/:requestId/reject', rejectUpgradeRequest);
adminRouter.get('/audit-logs', listAuditLogs);

export default adminRouter;
