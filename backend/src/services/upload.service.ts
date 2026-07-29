/**
 * Upload service.
 *
 * Responsibility: validate the staged ZIP on disk, record deployment metadata
 * in memory, and return the deploymentId. No extraction, Docker, or deploy.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env';

/** In-memory deployment record for this milestone (no database). */
export type DeploymentRecord = {
  deploymentId: string;
  storedPath: string;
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
};

/**
 * Finalizes a Multer-staged upload into a durable deployment folder entry.
 */
export async function storeUploadedProject(input: StoreUploadInput): Promise<StoreUploadResult> {
  const { deploymentId, file } = input;

  const expectedDir = path.join(env.uploadsDir, deploymentId);
  const expectedPath = path.join(expectedDir, 'project.zip');

  // Absolute-path safety: Multer must have written exactly where we expect.
  const resolvedStored = path.resolve(file.path);
  const resolvedExpected = path.resolve(expectedPath);

  if (resolvedStored !== resolvedExpected) {
    await safeCleanup(resolvedStored, expectedDir);
    throw new UploadServiceError('Upload path mismatch. Rejecting untrusted storage location.');
  }

  await fs.access(resolvedExpected);

  const record: DeploymentRecord = {
    deploymentId,
    storedPath: resolvedExpected,
    originalName: file.originalname,
    sizeBytes: file.size,
    uploadedAt: new Date().toISOString(),
  };

  deployments.set(deploymentId, record);

  console.log(`Stored ZIP at ${resolvedExpected} (${file.size} bytes)`);

  return { deploymentId };
}

/**
 * Looks up an in-memory deployment record. Used by later milestones.
 */
export function getDeployment(deploymentId: string): DeploymentRecord | undefined {
  return deployments.get(deploymentId);
}

/**
 * Domain error for upload failures that should map to HTTP 4xx.
 */
export class UploadServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'UploadServiceError';
    this.statusCode = statusCode;
  }
}

async function safeCleanup(filePath: string, directory: string): Promise<void> {
  try {
    await fs.unlink(filePath);
  } catch {
    // Best-effort cleanup only.
  }

  try {
    await fs.rmdir(directory);
  } catch {
    // Directory may be non-empty or already removed.
  }
}
