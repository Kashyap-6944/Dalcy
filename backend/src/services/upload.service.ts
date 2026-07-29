/**
 * Upload service.
 *
 * Responsibility: validate the staged ZIP on disk, hand off to the extractor,
 * run the read-only project analyzer, record deployment metadata in memory,
 * and return the deploymentId. No Docker or deploy logic.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';
import {
  extractProjectArchive,
  ExtractorServiceError,
} from './extractor.service';
import {
  projectAnalyzer,
  type ProjectAnalysis,
} from './project-analyzer.service';

/** In-memory deployment record for this milestone (no database). */
export type DeploymentRecord = {
  deploymentId: string;
  /** Absolute path to the extracted project root. */
  projectPath: string;
  /** Read-only analyzer metadata for later build/run milestones. */
  analysis: ProjectAnalysis;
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
};

/**
 * Finalizes a Multer-staged upload: validate ZIP → extract → analyze → record.
 */
export async function storeUploadedProject(input: StoreUploadInput): Promise<StoreUploadResult> {
  const { deploymentId, file } = input;

  const deploymentDir = path.join(env.uploadsDir, deploymentId);
  const zipPath = path.join(deploymentDir, 'project.zip');

  const resolvedStored = path.resolve(file.path);
  const resolvedZipPath = path.resolve(zipPath);
  const resolvedDeploymentDir = path.resolve(deploymentDir);

  if (resolvedStored !== resolvedZipPath) {
    await safeCleanupDeployment(resolvedDeploymentDir, resolvedStored);
    throw new UploadServiceError('Upload path mismatch. Rejecting untrusted storage location.');
  }

  await fs.access(resolvedZipPath);
  console.log(`Stored ZIP at ${resolvedZipPath} (${file.size} bytes)`);

  try {
    const { projectPath } = await extractProjectArchive({
      zipPath: resolvedZipPath,
      deploymentDir: resolvedDeploymentDir,
    });

    const analysis = await projectAnalyzer.analyze(projectPath);

    const record: DeploymentRecord = {
      deploymentId,
      projectPath,
      analysis,
      originalName: file.originalname,
      sizeBytes: file.size,
      uploadedAt: new Date().toISOString(),
    };

    deployments.set(deploymentId, record);

    return { deploymentId, projectPath, analysis };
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

export function getDeployment(deploymentId: string): DeploymentRecord | undefined {
  return deployments.get(deploymentId);
}

export class UploadServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'UploadServiceError';
    this.statusCode = statusCode;
  }
}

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
