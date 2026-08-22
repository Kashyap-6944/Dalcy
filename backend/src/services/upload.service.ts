/**
 * Upload service.
 *
 * Responsibility: validate the staged ZIP on disk, hand off to the extractor,
 * run the read-only project analyzer and runtime planner, record deployment
 * metadata in memory, and return the deploymentId. No Docker or deploy logic.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';
import {
  resolveApplicationName,
  ApplicationNameValidationError,
} from './application-name.service';
import { deploymentLog } from './deployment-log.service';
import {
  extractProjectArchive,
  ExtractorServiceError,
} from './extractor.service';
import type { SanitizationResult } from './packaging-exclusions.service';
import {
  projectAnalyzer,
  type ProjectAnalysis,
} from './project-analyzer.service';
import { readProjectEnvironment } from './publy-config.service';
import {
  runtimePlanner,
  type RuntimePlan,
} from './runtime-planner.service';

/** In-memory deployment record for this milestone (no database). */
export type DeploymentRecord = {
  deploymentId: string;
  /** Human-readable application name resolved for this deployment. */
  applicationName: string;
  /** Absolute path to the extracted project root. */
  projectPath: string;
  /** Read-only analyzer metadata for later build/run milestones. */
  analysis: ProjectAnalysis;
  /** Deployment decisions derived from analysis (null if unknown). */
  plan: RuntimePlan | null;
  /** User-defined runtime environment from publy.json "env". */
  environment: Record<string, string>;
  /** Artifact exclusion applied after ZIP extraction. */
  contextSanitization: SanitizationResult;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
};

/** Process-local registry of successful uploads. Cleared on restart. */
const deployments = new Map<string, DeploymentRecord>();

export type StoreUploadInput = {
  deploymentId: string;
  file: Express.Multer.File;
  /** Explicit application name from the request (already client-prioritized). */
  requestedName?: string;
};

export type StoreUploadResult = {
  deploymentId: string;
  applicationName: string;
  projectPath: string;
  analysis: ProjectAnalysis;
  plan: RuntimePlan | null;
};

/**
 * Finalizes a Multer-staged upload: validate ZIP → extract → analyze → plan → record.
 */
export async function storeUploadedProject(input: StoreUploadInput): Promise<StoreUploadResult> {
  const { deploymentId, file, requestedName } = input;

  const deploymentDir = path.join(env.uploadsDir, deploymentId);
  const zipPath = path.join(deploymentDir, 'project.zip');

  // Absolute-path safety: Multer must have written exactly where we expect.
  const resolvedStored = path.resolve(file.path);
  const resolvedZipPath = path.resolve(zipPath);
  const resolvedDeploymentDir = path.resolve(deploymentDir);

  if (resolvedStored !== resolvedZipPath) {
    await safeCleanupDeployment(resolvedDeploymentDir, resolvedStored);
    throw new UploadServiceError('Upload path mismatch. Rejecting untrusted storage location.');
  }

  await fs.access(resolvedZipPath);
  deploymentLog.write({
    deploymentId,
    source: 'UPLOAD',
    level: 'SUCCESS',
    message: `Stored archive (${file.size} bytes).`,
  });

  try {
    const { projectPath, sanitization } = await extractProjectArchive({
      deploymentId,
      zipPath: resolvedZipPath,
      deploymentDir: resolvedDeploymentDir,
    });

    const resolvedName = await resolveApplicationName({
      deploymentId,
      requestedName,
      projectPath,
    });
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: `Application name resolved to "${resolvedName.name}" (${resolvedName.source}).`,
    });

    const environment = await readProjectEnvironment(deploymentId, projectPath);

    const analysis = await projectAnalyzer.analyze(projectPath, deploymentId);
    const plan = runtimePlanner.plan(analysis, deploymentId);

    const record: DeploymentRecord = {
      deploymentId,
      applicationName: resolvedName.name,
      projectPath,
      analysis,
      plan,
      environment,
      contextSanitization: sanitization,
      originalName: file.originalname,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };

    deployments.set(deploymentId, record);

    return {
      deploymentId,
      applicationName: resolvedName.name,
      projectPath,
      analysis,
      plan,
    };
  } catch (error) {
    await safeCleanupDeployment(resolvedDeploymentDir, resolvedZipPath);

    if (error instanceof ExtractorServiceError) {
      throw error;
    }

    if (
      error instanceof UploadServiceError ||
      error instanceof ApplicationNameValidationError
    ) {
      throw error;
    }

    throw new UploadServiceError(
      error instanceof Error ? error.message : 'Failed to process uploaded project.',
      500,
    );
  }
}

/**
 * Looks up an in-memory deployment record. Used by later milestones.
 */
export function getDeployment(deploymentId: string): DeploymentRecord | undefined {
  return deployments.get(deploymentId);
}

/**
 * Domain error for upload failures that should map to HTTP 4xx/5xx.
 */
export class UploadServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'UploadServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * Removes a failed deployment directory (ZIP + any partial extract).
 */
async function safeCleanupDeployment(deploymentDir: string, zipPath?: string): Promise<void> {
  if (zipPath) {
    try {
      await fs.unlink(zipPath);
    } catch {
      // Best-effort cleanup only.
    }
  }

  try {
    await fs.rm(deploymentDir, { recursive: true, force: true });
  } catch {
    // Best-effort cleanup only.
  }
}
