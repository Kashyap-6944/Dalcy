/**
 * Deployment management controller.
 *
 * Thin HTTP adapters for registry reads and stop/restart/delete lifecycle
 * actions. Business coordination lives in DeploymentManagementService.
 */
import type { Request, Response } from 'express';
import {
  deploymentActivity,
  type DeploymentActivityStage,
} from '../services/deployment-activity.service';
import { deploymentLog } from '../services/deployment-log.service';
import { deploymentManagement } from '../services/deployment-management.service';
import { deploymentRegistry } from '../services/deployment-registry.service';
import { getDeployment } from '../services/upload.service';

export function listDeployments(_req: Request, res: Response): void {
  res.status(200).json({
    success: true,
    deployments: deploymentRegistry.list(),
  });
}

export function getDeploymentRecord(req: Request, res: Response): void {
  const deploymentId = readDeploymentId(req);
  const deployment = deploymentId
    ? deploymentRegistry.get(deploymentId)
    : undefined;

  if (!deployment) {
    res.status(404).json({
      success: false,
      error: `Deployment "${deploymentId ?? ''}" not found.`,
    });
    return;
  }

  // Additive: runtime configuration snapshot for deployments whose upload
  // record is still in memory. Older clients simply ignore this field.
  const uploadRecord = deploymentId ? getDeployment(deploymentId) : undefined;
  const runtime = uploadRecord?.plan
    ? {
        baseImage: uploadRecord.plan.baseImage,
        installCommand: uploadRecord.plan.installCommand,
        buildCommand: uploadRecord.plan.buildCommand,
        startCommand: uploadRecord.plan.startCommand,
        exposedPort: uploadRecord.plan.exposedPort,
        healthCheck: uploadRecord.plan.healthCheck,
        packageManager: uploadRecord.plan.packageManager,
        packageManagerVersion: uploadRecord.plan.packageManagerVersion,
        packageManagerProvisioning: uploadRecord.plan.packageManagerProvisioning,
        environment: {
          ...uploadRecord.plan.environment,
          ...uploadRecord.environment,
        },
      }
    : null;

  res.status(200).json({
    success: true,
    deployment,
    runtime,
  });
}

export async function stopDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  await handleAction(
    req,
    res,
    (deploymentId) => deploymentManagement.stop(deploymentId),
    {
      operation: 'stop',
      startedStage: 'STOPPING',
      startedMessage: 'Deployment stopping',
      completedStage: 'STOPPED',
      completedMessage: 'Deployment stopped',
    },
  );
}

export async function restartDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  await handleAction(
    req,
    res,
    (deploymentId) => deploymentManagement.restart(deploymentId),
    {
      operation: 'restart',
      startedStage: 'RESTARTING',
      startedMessage: 'Deployment restarting',
      completedStage: 'RESTARTED',
      completedMessage: 'Deployment restarted',
    },
  );
}

export async function deleteDeployment(
  req: Request,
  res: Response,
): Promise<void> {
  await handleAction(
    req,
    res,
    (deploymentId) => deploymentManagement.delete(deploymentId),
    {
      operation: 'delete',
      startedStage: 'DELETING',
      startedMessage: 'Deployment deletion started',
      completedStage: 'DELETED',
      completedMessage: 'Deployment deleted',
    },
  );
}

type ActionResult = Awaited<
  ReturnType<
    | typeof deploymentManagement.stop
    | typeof deploymentManagement.restart
    | typeof deploymentManagement.delete
  >
>;

type ActivityAction = {
  operation: 'stop' | 'restart' | 'delete';
  startedStage: DeploymentActivityStage;
  startedMessage: string;
  completedStage: DeploymentActivityStage;
  completedMessage: string;
};

async function handleAction(
  req: Request,
  res: Response,
  action: (deploymentId: string) => Promise<ActionResult>,
  activityAction: ActivityAction,
): Promise<void> {
  const deploymentId = readDeploymentId(req);

  if (!deploymentId) {
    res.status(400).json({
      success: false,
      error: 'deploymentId is required.',
    });
    return;
  }

  try {
    deploymentActivity.record({
      deploymentId,
      stage: activityAction.startedStage,
      level: 'INFO',
      message: activityAction.startedMessage,
      metadata: { operation: activityAction.operation },
    });
    const result = await action(deploymentId);

    if (!result.success) {
      deploymentLog.write({
        deploymentId,
        source: 'SYSTEM',
        level: 'ERROR',
        message: `${activityAction.operation} failed: ${result.error}`,
      });
      deploymentActivity.record({
        deploymentId,
        stage: 'FAILED',
        level: 'ERROR',
        message: result.error,
        metadata: { operation: activityAction.operation },
      });
      res.status(result.notFound ? 404 : 500).json(result);
      return;
    }

    deploymentActivity.record({
      deploymentId,
      stage: activityAction.completedStage,
      level: 'SUCCESS',
      message: activityAction.completedMessage,
      metadata: { operation: activityAction.operation },
    });
    res.status(200).json(result);
  } catch (error) {
    deploymentLog.write({
      deploymentId,
      source: 'SYSTEM',
      level: 'ERROR',
      message:
        error instanceof Error
          ? error.message
          : 'Unexpected deployment management failure.',
    });
    deploymentActivity.record({
      deploymentId,
      stage: 'FAILED',
      level: 'ERROR',
      message:
        error instanceof Error
          ? error.message
          : 'Unexpected deployment management failure.',
      metadata: { operation: activityAction.operation },
    });
    res.status(500).json({
      success: false,
      error:
        error instanceof Error
          ? error.message
          : 'Unexpected deployment management failure.',
      logs: [],
    });
  }
}

function readDeploymentId(req: Request): string | undefined {
  const rawId = req.params.deploymentId;
  return (Array.isArray(rawId) ? rawId[0] : rawId)?.trim();
}
