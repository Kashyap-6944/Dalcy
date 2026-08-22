/**
 * Extractor service.
 *
 * Responsibility: unpack an uploaded project ZIP into
 * uploads/{deploymentId}/project/, optionally flatten a single top-level
 * folder, verify the result, and delete the archive. No framework detection
 * or deployment logic lives here.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import extract from 'extract-zip';
import { deploymentLog } from './deployment-log.service';
import {
  formatByteSize,
  sanitizeProjectTree,
  type SanitizationResult,
} from './packaging-exclusions.service';

export type ExtractArchiveInput = {
  deploymentId: string;
  /** Absolute path to the staged project.zip. */
  zipPath: string;
  /** Absolute path to uploads/{deploymentId}. */
  deploymentDir: string;
};

export type ExtractArchiveResult = {
  /** Absolute path to uploads/{deploymentId}/project. */
  projectPath: string;
  /** Artifact exclusion result applied after extraction. */
  sanitization: SanitizationResult;
};

/**
 * Domain error for extraction failures that should map to HTTP error responses.
 */
export class ExtractorServiceError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'ExtractorServiceError';
    this.statusCode = statusCode;
  }
}

/**
 * Extracts a ZIP into `{deploymentDir}/project`, flattens a single root folder
 * when present, verifies output, then deletes the ZIP.
 */
export async function extractProjectArchive(
  input: ExtractArchiveInput,
): Promise<ExtractArchiveResult> {
  const zipPath = path.resolve(input.zipPath);
  const deploymentDir = path.resolve(input.deploymentDir);
  const projectPath = path.join(deploymentDir, 'project');

  deploymentLog.write({
    deploymentId: input.deploymentId,
    source: 'UPLOAD',
    level: 'INFO',
    message: `Extracting archive to ${projectPath}.`,
  });

  try {
    await fs.mkdir(projectPath, { recursive: true });

    // extract-zip requires an absolute destination directory.
    await extract(zipPath, { dir: projectPath });

    await assertNonEmptyDirectory(projectPath);

    await flattenSingleRootFolder(projectPath, input.deploymentId);
    await assertNonEmptyDirectory(projectPath);

    const sanitization = await sanitizeProjectTree(projectPath);
    deploymentLog.write({
      deploymentId: input.deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: `Sanitized extracted project: excluded ${sanitization.excludedFileCount.toLocaleString('en-US')} generated/development files, kept ${sanitization.includedFileCount.toLocaleString('en-US')} (${formatByteSize(sanitization.includedBytes)}).`,
    });

    await fs.unlink(zipPath);
    deploymentLog.write({
      deploymentId: input.deploymentId,
      source: 'UPLOAD',
      level: 'SUCCESS',
      message: 'Archive extracted successfully.',
    });

    return { projectPath, sanitization };
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Failed to extract uploaded ZIP.';
    deploymentLog.write({
      deploymentId: input.deploymentId,
      source: 'UPLOAD',
      level: 'ERROR',
      message: `Archive extraction failed: ${message}`,
    });
    await cleanupPartialExtraction(projectPath, input.deploymentId);

    if (error instanceof ExtractorServiceError) {
      throw error;
    }

    throw new ExtractorServiceError(message, 400);
  }
}

/**
 * If the archive contained a single top-level directory (e.g. invoice-app/),
 * move its children up into project/ so later milestones always inspect a
 * stable project root.
 */
async function flattenSingleRootFolder(
  projectPath: string,
  deploymentId: string,
): Promise<void> {
  const entries = await fs.readdir(projectPath, { withFileTypes: true });
  const meaningful = entries.filter((entry) => !isIgnorableArchiveNoise(entry.name));

  if (meaningful.length !== 1 || !meaningful[0].isDirectory()) {
    return;
  }

  const nestedRoot = path.join(projectPath, meaningful[0].name);
  const nestedChildren = await fs.readdir(nestedRoot);

  for (const child of nestedChildren) {
    const from = path.join(nestedRoot, child);
    const to = path.join(projectPath, child);

    // Avoid clobbering if a name somehow already exists at the project root.
    try {
      await fs.access(to);
      throw new ExtractorServiceError(
        `Cannot flatten archive: "${child}" already exists at the project root.`,
      );
    } catch (error) {
      if (error instanceof ExtractorServiceError) {
        throw error;
      }
      // access failed → destination is free.
    }

    await fs.rename(from, to);
  }

  await fs.rm(nestedRoot, { recursive: true, force: true });

  // Drop common archive noise left beside the nested root.
  for (const entry of entries) {
    if (isIgnorableArchiveNoise(entry.name)) {
      await fs.rm(path.join(projectPath, entry.name), { recursive: true, force: true });
    }
  }

  deploymentLog.write({
    deploymentId,
    source: 'UPLOAD',
    level: 'INFO',
    message: `Flattened archive root folder "${meaningful[0].name}".`,
  });
}

async function assertNonEmptyDirectory(directory: string): Promise<void> {
  const entries = await fs.readdir(directory);
  const meaningful = entries.filter((name) => !isIgnorableArchiveNoise(name));

  if (meaningful.length === 0) {
    throw new ExtractorServiceError('Extraction produced an empty project directory.');
  }
}

function isIgnorableArchiveNoise(name: string): boolean {
  return name === '__MACOSX' || name === '.DS_Store' || name === 'Thumbs.db';
}

async function cleanupPartialExtraction(
  projectPath: string,
  deploymentId: string,
): Promise<void> {
  try {
    await fs.rm(projectPath, { recursive: true, force: true });
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'WARNING',
      message: `Cleaned partial extraction at ${projectPath}.`,
    });
  } catch (error) {
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'ERROR',
      message: `Failed to clean partial extraction at ${projectPath}: ${
        error instanceof Error ? error.message : 'Unknown cleanup error.'
      }`,
    });
  }
}
