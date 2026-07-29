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

export type ExtractArchiveInput = {
  /** Absolute path to the staged project.zip. */
  zipPath: string;
  /** Absolute path to uploads/{deploymentId}. */
  deploymentDir: string;
};

export type ExtractArchiveResult = {
  /** Absolute path to uploads/{deploymentId}/project. */
  projectPath: string;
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

  console.log(`Received ZIP ${zipPath}`);
  console.log(`Extraction started → ${projectPath}`);

  try {
    await fs.mkdir(projectPath, { recursive: true });

    // extract-zip requires an absolute destination directory.
    await extract(zipPath, { dir: projectPath });

    await assertNonEmptyDirectory(projectPath);
    console.log('Extraction completed');

    await flattenSingleRootFolder(projectPath);
    await assertNonEmptyDirectory(projectPath);

    await fs.unlink(zipPath);
    console.log('ZIP deleted');

    return { projectPath };
  } catch (error) {
    console.error('Extraction failed', error);
    await cleanupPartialExtraction(projectPath);

    if (error instanceof ExtractorServiceError) {
      throw error;
    }

    const message =
      error instanceof Error ? error.message : 'Failed to extract uploaded ZIP.';

    throw new ExtractorServiceError(message, 400);
  }
}

/**
 * If the archive contained a single top-level directory (e.g. invoice-app/),
 * move its children up into project/ so later milestones always inspect a
 * stable project root.
 */
async function flattenSingleRootFolder(projectPath: string): Promise<void> {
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

  console.log(`Flattened root folder "${meaningful[0].name}"`);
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

async function cleanupPartialExtraction(projectPath: string): Promise<void> {
  try {
    await fs.rm(projectPath, { recursive: true, force: true });
    console.log(`Cleaned partial extraction at ${projectPath}`);
  } catch (error) {
    console.error(`Failed to clean partial extraction at ${projectPath}`, error);
  }
}
