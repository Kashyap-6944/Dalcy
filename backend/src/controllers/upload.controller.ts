/**
 * Upload controller.
 *
 * Responsibility: thin HTTP adapter — translate Express request/response into
 * upload.service calls. No storage or extraction logic lives here.
 */
import type { Response } from 'express';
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
import { storeUploadedProject, UploadServiceError } from '../services/upload.service';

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

    deploymentRegistry.create({
      deploymentId,
      applicationName: requestedName ?? null,
      status: 'UPLOADED',
    });
    registeredDeploymentId = deploymentId;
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
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'SUCCESS',
      message: 'Project upload processed successfully.',
    });
    // Project-centric linkage: same application name → same project, next
    // deployment number. First publish creates the project with Deployment #1.
    const project = projectRegistry.ensureProject(result.applicationName);
    const publishMeta = await readPublishMetadata(
      deploymentId,
      result.projectPath,
    );
    if (publishMeta) {
      projectRegistry.updateMetadata(project.projectId, publishMeta);
    }
    const deploymentNumber = projectRegistry.nextDeploymentNumber(
      project.projectId,
    );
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

    deploymentRegistry.update(deploymentId, {
      status: 'ANALYZED',
      applicationName: result.applicationName,
      projectId: project.projectId,
      deploymentNumber,
      framework: result.analysis.framework,
      runtime: result.analysis.runtime,
    });

    if (result.plan) {
      deploymentRegistry.update(deploymentId, {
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
      plan: result.plan,
    });
  } catch (error) {
    if (
      registeredDeploymentId &&
      deploymentRegistry.get(registeredDeploymentId)
    ) {
      deploymentRegistry.update(registeredDeploymentId, {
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

  if (typeof raw !== 'string') {
    return undefined;
  }

  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}
