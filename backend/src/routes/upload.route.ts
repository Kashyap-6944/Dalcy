/**
 * Upload route.
 *
 * Responsibility: wire HTTP path POST / to upload middleware + controller.
 * Mounted at /upload by the Express application.
 */
import { Router } from 'express';
import { uploadProject } from '../controllers/upload.controller';
import {
  assignDeploymentId,
  uploadProjectMiddleware,
} from '../middleware/upload.middleware';
import {
  attachSession,
  requireAuth,
} from '../middleware/auth.middleware';


const uploadRouter: Router = Router();

/**
 * POST /
 * Accepts multipart/form-data field `project` (ZIP only, max 250MB).
 */
uploadRouter.post(
  '/',
  attachSession,
  requireAuth,
  assignDeploymentId,
  uploadProjectMiddleware,
  uploadProject,
);
export default uploadRouter;
