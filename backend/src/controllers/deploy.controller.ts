/**
 * Deploy controller.
 *
 * Responsibility: thin HTTP adapters for deploy endpoints.
 * Full pipeline → orchestrator; container-only run → container runner.
 */
import type { Request, Response } from 'express';
import {
  containerRunner,
  imageExists,
} from '../services/container-runner.service';
import { deploymentOrchestrator } from '../services/deployment-orchestrator.service';
import { getDeployment } from '../services/upload.service';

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
      logs: result.logs,
      duration: result.duration,
    });
    return;
  }

  res.status(200).json({
    success: true,
    deploymentId: result.deploymentId,
    analysis: result.analysis,
    runtimePlan: result.runtimePlan,
    image: result.image,
    container: result.container,
    duration: result.duration,
  });
}

/**
 * POST /deploy/:deploymentId/run
 * Loads runtime plan, ensures image exists, allocates port, runs one container.
 */
export async function runDeploymentContainer(req: Request, res: Response): Promise<void> {
  try {
    const deploymentId = readDeploymentId(req);

    if (!deploymentId) {
      res.status(400).json({
        success: false,
        error: 'deploymentId is required.',
      });
      return;
    }

    const deployment = getDeployment(deploymentId);

    if (!deployment) {
      res.status(404).json({
        success: false,
        error: `Deployment "${deploymentId}" not found. Upload a project first.`,
      });
      return;
    }

    if (!deployment.plan) {
      res.status(400).json({
        success: false,
        error: 'Deployment has no runtime plan (unknown/unsupported framework).',
      });
      return;
    }

    const imageName = `publy-${deploymentId}`;
    const exists = await imageExists(imageName);

    if (!exists) {
      res.status(400).json({
        success: false,
        error: `Image "${imageName}" not found. Build the image before running.`,
      });
      return;
    }

    const result = await containerRunner.run({
      deploymentId,
      imageName,
      plan: deployment.plan,
    });

    if (!result.success) {
      res.status(500).json({
        success: false,
        logs: result.logs,
        error: result.error,
      });
      return;
    }

    res.status(200).json({
      success: true,
      containerId: result.containerId,
      containerName: result.containerName,
      hostPort: result.hostPort,
      containerPort: result.containerPort,
    });
  } catch (error) {
    console.error('Container run failed unexpectedly', error);

    res.status(500).json({
      success: false,
      error: error instanceof Error ? error.message : 'Failed to run container.',
    });
  }
}

function readDeploymentId(req: Request): string | undefined {
  const rawId = req.params.deploymentId;
  return (Array.isArray(rawId) ? rawId[0] : rawId)?.trim();
}
