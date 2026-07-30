import type { Request, Response } from 'express';
import { deploymentActivity } from '../services/deployment-activity.service';

export function listDeploymentActivity(req: Request, res: Response): void {
  const rawDeploymentId = req.params.deploymentId;
  const deploymentId = (
    Array.isArray(rawDeploymentId) ? rawDeploymentId[0] : rawDeploymentId
  )?.trim();

  if (!deploymentId) {
    res.status(400).json({
      success: false,
      error: 'deploymentId is required.',
    });
    return;
  }

  res.status(200).json({
    success: true,
    activities: deploymentActivity.list(deploymentId),
  });
}
