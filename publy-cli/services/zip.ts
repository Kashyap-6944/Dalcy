/**
 * Project ZIP service.
 *
 * Streams the current project into a temporary archive using the shared
 * packaging exclusion policy — source in, local environments and artifacts out.
 */
import fs from 'node:fs';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { ZipArchive } from 'archiver';
import { planProjectPackaging } from './packaging-exclusions.js';

export type ProjectArchive = {
  zipPath: string;
  sizeBytes: number;
  includedFileCount: number;
  excludedFileCount: number;
  cleanup: () => Promise<void>;
};

export async function createProjectArchive(
  projectDirectory: string,
  options?: { applyExclusions?: boolean },
): Promise<ProjectArchive> {
  const source = path.resolve(projectDirectory);
  const sourceStats = await stat(source);

  if (!sourceStats.isDirectory()) {
    throw new Error(`Project path is not a directory: ${source}`);
  }

  const plan = await planProjectPackaging(source, options);
  const temporaryDirectory = await mkdtemp(
    path.join(os.tmpdir(), 'publy-cli-'),
  );
  const zipPath = path.join(temporaryDirectory, 'project.zip');

  await new Promise<void>((resolve, reject) => {
    const output = fs.createWriteStream(zipPath);
    const archive = new ZipArchive({
      zlib: { level: 9 },
    });

    output.on('close', resolve);
    output.on('error', reject);
    archive.on('error', reject);
    archive.on('warning', (error: Error & { code?: string }) => {
      if (error.code !== 'ENOENT') {
        reject(error);
      }
    });

    archive.pipe(output);

    for (const relative of plan.included) {
      archive.file(path.join(source, ...relative.split('/')), {
        name: relative,
      });
    }

    void archive.finalize();
  });

  const archiveStats = await stat(zipPath);

  return {
    zipPath,
    sizeBytes: archiveStats.size,
    includedFileCount: plan.includedFileCount,
    excludedFileCount: plan.excludedFileCount,
    cleanup: () =>
      rm(temporaryDirectory, {
        recursive: true,
        force: true,
      }),
  };
}

export function formatArchiveSize(bytes: number): string {
  if (bytes < 1_024) {
    return `${bytes} B`;
  }

  if (bytes < 1_024 * 1_024) {
    return `${(bytes / 1_024).toFixed(1)} KB`;
  }

  return `${(bytes / (1_024 * 1_024)).toFixed(1)} MB`;
}
