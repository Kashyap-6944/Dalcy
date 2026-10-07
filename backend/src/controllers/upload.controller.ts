/**
 * Upload controller.
 *
 * Responsibility: thin HTTP adapter — translate Express request/response into
 * upload.service calls. Quota checks happen here before extraction/build work
 * is wasted; policy lives in the plan/quota services.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Response } from 'express';
import { env } from '../config/env';
import type { UploadRequest } from '../middleware/upload.middleware';
import {
  assertValidApplicationName,
  ApplicationNameValidationError,
} from '../services/application-name.service';
import { deploymentActivity } from '../services/deployment-activity.service';
import { deploymentLog } from '../services/deployment-log.service';
import { deploymentRegistry } from '../services/deployment-registry.service';
import { projectRegistry } from '../services/project-registry.service';
import { ExtractorServiceError } from '../services/extractor.service';
import { readPublishMetadata } from '../services/publy-config.service';
import { currentUserContext } from '../identity/current-user.context';
import { storeUploadedProject, UploadServiceError } from '../services/upload.service';
import type { DeploymentRuntimeSnapshot } from '../services/deployment-registry.service';
import type { RuntimePlan } from '../services/runtime-planner.service';
import { quotaService } from '../plans/quota.service';
import { QuotaExceededError, toQuotaResponse } from '../plans/quota.errors';
import { toPublicRuntimePlan } from '../http/public-deployment';

/**
 * POST /upload
 * Accepts a ZIP, stores it, extracts into project/, returns deploymentId.
 */
export async function uploadProject(req: UploadRequest, res: Response): Promise<void> {
  let registeredDeploymentId: string | undefined;

  try {
    const deploymentId = req.deploymentId;
    const file = req.file;

    if (!deploymentId) {
      res.status(400).json({
        success: false,
        error: 'Missing deployment id for this upload.',
      });
      return;
    }

    if (!file) {
      res.status(400).json({
        success: false,
        error: 'No ZIP file provided. Send multipart field "project" with a .zip file.',
      });
      return;
    }

    const requestedName = readRequestedApplicationName(req);

    if (requestedName) {
      // Fail fast before any extraction work when the override is invalid.
      assertValidApplicationName(requestedName);
    }

    const user = currentUserContext.getCurrentUser();
    try {
      await quotaService.assertUploadAccepted(user.id, file.size);
    } catch (error) {
      await cleanupUploadWorkspace(deploymentId);
      throw error;
    }

    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: 'Receiving project archive.',
    });
    deploymentActivity.record({
      deploymentId,
      stage: 'UPLOAD_STARTED',
      level: 'INFO',
      message: 'Project upload started',
      metadata: {
        fileName: file.originalname,
        sizeBytes: file.size,
      },
    });

    const result = await storeUploadedProject({
      deploymentId,
      file,
      requestedName,
    });

    let reserved;
    try {
      reserved = await quotaService.reservePublish({
        userId: user.id,
        applicationName: result.applicationName,
        uploadBytes: file.size,
        deploymentId,
      });
    } catch (error) {
      await cleanupUploadWorkspace(deploymentId);
      throw error;
    }

    projectRegistry.remember(reserved.project);
    deploymentRegistry.remember(reserved.deployment);
    registeredDeploymentId = deploymentId;

    const project = await projectRegistry.ensureProject(
      result.applicationName,
      user.id,
    );
    const publishMeta = await readPublishMetadata(
      deploymentId,
      result.projectPath,
    );
    if (publishMeta) {
      await projectRegistry.updateMetadata(project.projectId, publishMeta);
    }
    const deploymentNumber = await projectRegistry.nextDeploymentNumber(
      project.projectId,
    );
    const runtimeSnapshot = result.plan
      ? runtimeSnapshotFromPlan(result.plan)
      : null;
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'SUCCESS',
      message: 'Project upload processed successfully.',
    });
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: `Deployment #${deploymentNumber} of project "${project.name}".`,
    });

    deploymentActivity.record({
      deploymentId,
      stage: 'UPLOAD_COMPLETED',
      level: 'SUCCESS',
      message: 'Project uploaded and extracted',
      metadata: {
        applicationName: result.applicationName,
        projectId: project.projectId,
        deploymentNumber,
        framework: result.analysis.framework,
        runtime: result.analysis.runtime,
      },
    });

    await deploymentRegistry.update(deploymentId, {
      status: 'ANALYZED',
      applicationName: result.applicationName,
      projectId: project.projectId,
      deploymentNumber,
      framework: result.analysis.framework,
      runtime: result.analysis.runtime,
      runtimeSnapshot,
      uploadSizeBytes: reserved.deployment.uploadSizeBytes,
    });

    if (result.plan) {
      await deploymentRegistry.update(deploymentId, {
        status: 'PLANNED',
      });
    }

    res.status(201).json({
      success: true,
      deploymentId: result.deploymentId,
      applicationName: result.applicationName,
      projectId: project.projectId,
      deploymentNumber,
      message: 'Project uploaded and extracted successfully.',
      analysis: result.analysis,
      plan: toPublicRuntimePlan(result.plan),
    });
  } catch (error) {
    if (
      registeredDeploymentId &&
      deploymentRegistry.get(registeredDeploymentId)
    ) {
      await deploymentRegistry.update(registeredDeploymentId, {
        status: 'FAILED',
        completedAt: new Date().toISOString(),
      });
      deploymentActivity.record({
        deploymentId: registeredDeploymentId,
        stage: 'FAILED',
        level: 'ERROR',
        message:
          error instanceof Error ? error.message : 'Project upload failed',
        metadata: { operation: 'upload' },
      });
      deploymentLog.write({
        deploymentId: registeredDeploymentId,
        source: 'UPLOAD',
        level: 'ERROR',
        message:
          error instanceof Error ? error.message : 'Project upload failed.',
      });
    }

    if (error instanceof QuotaExceededError) {
      res.status(error.statusCode).json(toQuotaResponse(error));
      return;
    }

    if (error instanceof ApplicationNameValidationError) {
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
        code: error.code,
        details: error.details,
      });
      return;
    }

    if (error instanceof UploadServiceError || error instanceof ExtractorServiceError) {
      res.status(error.statusCode).json({
        success: false,
        error: error.message,
      });
      return;
    }

    console.error('[UPLOAD_CONTROLLER_ERROR]', {
      deploymentId: req.deploymentId,
      error: error instanceof Error
        ? {
            name: error.name,
            message: error.message,
            stack: error.stack,
          }
        : error,
    });

    res.status(500).json({
      success: false,
      error: 'Failed to store uploaded project.',
    });
  }
}

/** Reads the multipart "applicationName" text field, when provided. */
function readRequestedApplicationName(req: UploadRequest): string | undefined {
  const body = req.body as Record<string, unknown> | undefined;
  const raw = body?.applicationName;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }

  return undefined;
}

function runtimeSnapshotFromPlan(plan: RuntimePlan): DeploymentRuntimeSnapshot {
  return {
    baseImage: plan.baseImage,
    installCommand: plan.installCommand,
    buildCommand: plan.buildCommand,
    startCommand: plan.startCommand,
    exposedPort: plan.exposedPort,
    healthCheck: plan.healthCheck,
    packageManager: plan.packageManager,
    packageManagerVersion: plan.packageManagerVersion,
    packageManagerProvisioning: plan.packageManagerProvisioning,
    memoryLimit: env.runtimeMemoryLimit,
    cpuLimit: env.runtimeCpuLimit,
    environment: { ...plan.environment },
  };
}

async function cleanupUploadWorkspace(deploymentId: string): Promise<void> {
  await fs.rm(path.join(env.uploadsDir, deploymentId), {
    recursive: true,
    force: true,
  }).catch(() => undefined);
}
