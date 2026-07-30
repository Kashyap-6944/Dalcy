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
import { deploymentLog } from './deployment-log.service';
import {
  extractProjectArchive,
  ExtractorServiceError,
} from './extractor.service';
import {
  projectAnalyzer,
  type ProjectAnalysis,
} from './project-analyzer.service';
import {
  runtimePlanner,
  type RuntimePlan,
} from './runtime-planner.service';

/** In-memory deployment record for this milestone (no database). */
export type DeploymentRecord = {
  deploymentId: string;
  /** Absolute path to the extracted project root. */
  projectPath: string;
  /** Read-only analyzer metadata for later build/run milestones. */
  analysis: ProjectAnalysis;
  /** Deployment decisions derived from analysis (null if unknown). */
  plan: RuntimePlan | null;
  originalName: string;
  sizeBytes: number;
  uploadedAt: string;
};

/** Process-local registry of successful uploads. Cleared on restart. */
const deployments = new Map<string, DeploymentRecord>();

export type StoreUploadInput = {
  deploymentId: string;
  file: Express.Multer.File;
};

export type StoreUploadResult = {
  deploymentId: string;
  projectPath: string;
  analysis: ProjectAnalysis;
  plan: RuntimePlan | null;
};

/**
 * Finalizes a Multer-staged upload: validate ZIP → extract → analyze → plan → record.
 */
export async function storeUploadedProject(input: StoreUploadInput): Promise<StoreUploadResult> {
  const { deploymentId, file } = input;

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
    const { projectPath } = await extractProjectArchive({
      deploymentId,
      zipPath: resolvedZipPath,
      deploymentDir: resolvedDeploymentDir,
    });

    const analysis = await projectAnalyzer.analyze(projectPath, deploymentId);
    const plan = runtimePlanner.plan(analysis, deploymentId);

    const record: DeploymentRecord = {
      deploymentId,
      projectPath,
      analysis,
      plan,
      originalName: file.originalname,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };

    deployments.set(deploymentId, record);

    return { deploymentId, projectPath, analysis, plan };
  } catch (error) {
    await safeCleanupDeployment(resolvedDeploymentDir, resolvedZipPath);

    if (error instanceof ExtractorServiceError) {
      throw error;
    }

    if (error instanceof UploadServiceError) {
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
