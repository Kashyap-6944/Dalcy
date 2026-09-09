/**
 * Deploy controller.
 *
 * Responsibility: thin HTTP adapter for deployment endpoints.
 * All pipeline coordination is delegated to DeploymentOrchestratorService.
 */
import type { Request, Response } from 'express';
import { toPublicRuntimePlan } from '../http/public-deployment';
import { deploymentOrchestrator } from '../services/deployment-orchestrator.service';

/**
 * POST /deploy/:deploymentId
 * Runs analyze → plan → Dockerfile → build → run for an uploaded project.
 */
export async function deployProject(req: Request, res: Response): Promise<void> {
  const deploymentId = readDeploymentId(req);

  if (!deploymentId) {
    res.status(400).json({
      success: false,
      error: 'deploymentId is required.',
    });
    return;
  }

  const result = await deploymentOrchestrator.deploy(deploymentId);

  if (!result.success) {
    const status =
      result.failedStage === 'lookup'
        ? result.error.includes('not found')
          ? 404
          : 400
        : 500;

    res.status(status).json({
      success: false,
      failedStage: result.failedStage,
      error: result.error,
      failure: result.failure,
      logs: result.logs,
      duration: result.duration,
    });
    return;
  }

  res.status(200).json({
    success: true,
    deploymentId: result.deploymentId,
    analysis: result.analysis,
    runtimePlan: toPublicRuntimePlan(result.runtimePlan),
    image: result.image,
    container: result.container,
    duration: result.duration,
  });
}

function readDeploymentId(req: Request): string | undefined {
  const rawId = req.params.deploymentId;
  return (Array.isArray(rawId) ? rawId[0] : rawId)?.trim();
}
