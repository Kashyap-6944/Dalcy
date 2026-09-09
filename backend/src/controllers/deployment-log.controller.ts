import type { Request, Response } from 'express';
import { getOwnedDeployment } from '../identity/authorization.service';
import { deploymentLog } from '../services/deployment-log.service';

export function listDeploymentLogs(req: Request, res: Response): void {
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

  const deployment = getOwnedDeployment(deploymentId);
  if (!deployment) {
    res.status(404).json({
      success: false,
      error: `Deployment "${deploymentId}" not found.`,
    });
    return;
  }

  const applicationName = deployment.applicationName ?? null;

  res
    .status(200)
    .json(
      deploymentLog
        .list(deploymentId)
        .map((entry) => ({ ...entry, applicationName })),
    );
}
