import type { Request, Response } from 'express';
import { deploymentLog } from '../services/deployment-log.service';
import { deploymentRegistry } from '../services/deployment-registry.service';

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

  // The response stays a bare array for backward compatibility; the name is
  // added per entry as an additive field.
  const applicationName =
    deploymentRegistry.get(deploymentId)?.applicationName ?? null;

  res
    .status(200)
    .json(
      deploymentLog
        .list(deploymentId)
        .map((entry) => ({ ...entry, applicationName })),
    );
}
