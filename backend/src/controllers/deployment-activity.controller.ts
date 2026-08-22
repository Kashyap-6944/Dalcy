import type { Request, Response } from 'express';
import { deploymentActivity } from '../services/deployment-activity.service';
import { deploymentRegistry } from '../services/deployment-registry.service';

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

  const applicationName =
    deploymentRegistry.get(deploymentId)?.applicationName ?? null;

  res.status(200).json({
    success: true,
    applicationName,
    activities: deploymentActivity
      .list(deploymentId)
      .map((activity) => ({ ...activity, applicationName })),
  });
}
