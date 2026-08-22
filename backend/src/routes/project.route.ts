import { Router } from 'express';
import {
  getProject,
  listProjectDeployments,
  listProjects,
  updateProjectMetadata,
} from '../controllers/project.controller';

const projectRouter: Router = Router();

projectRouter.get('/projects', listProjects);
projectRouter.get('/projects/:projectId', getProject);
projectRouter.get('/projects/:projectId/deployments', listProjectDeployments);
projectRouter.patch('/projects/:projectId', updateProjectMetadata);

export default projectRouter;
