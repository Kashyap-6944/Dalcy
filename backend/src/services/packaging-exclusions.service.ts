/**
 * Central artifact exclusion policy for Publy.
 *
 * Reused by CLI publish packaging, ZIP/API/dashboard extraction,
 * and Docker build-context preparation. Do not copy this list elsewhere.
 *
 * Exclude local development environments and generated artifacts.
 * Never drop legitimate application source just because a directory
 * happens to be named build, dist, env, or ENV.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

/** Directories that are always generated/dev artifacts at any depth. */
const ALWAYS_EXCLUDE_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  '.next',
  '.turbo',
  '.vercel',
  '.venv',
  '__pycache__',
  '.pytest_cache',
  '.mypy_cache',
  '.ruff_cache',
  '.tox',
  '.nox',
  '.ipynb_checkpoints',
  'htmlcov',
  'site-packages',
]);

/**
 * Known application source directory names. Children named build/dist/env
 * under these paths are treated as source, not artifacts.
 */
const SOURCE_DIR_NAMES = new Set([
  'src',
  'app',
  'api',
  'server',
  'backend',
  'routes',
  'components',
  'pages',
  'public',
  'static',
]);

const AMBIGUOUS_ARTIFACT_DIR_NAMES = new Set(['build', 'dist', 'out', 'coverage']);

const ENV_DIR_NAMES = new Set(['env', 'ENV']);

const DOCKERIGNORE_BEGIN = '# >>> publy-deployment-exclusions';
const DOCKERIGNORE_END = '# <<< publy-deployment-exclusions';

export type PackagingPlan = {
  /** Project-relative POSIX paths of files to include. */
  included: string[];
  includedFileCount: number;
  excludedFileCount: number;
};

export type SanitizationResult = PackagingPlan & {
  totalFileCount: number;
  includedBytes: number;
  excludedPaths?: string[];
  /** Contextual dockerignore paths collected before the tree was cleaned. */
  contextualIgnorePaths: string[];
};

/**
 * Walk a project tree and decide which files belong in the upload archive
 * or Docker build context. Does not follow symbolic links.
 */
export async function planProjectPackaging(
  projectRoot: string,
  options?: { applyExclusions?: boolean },
): Promise<PackagingPlan> {
  const root = path.resolve(projectRoot);
  const included: string[] = [];
  let excludedFileCount = 0;
  const applyExclusions = options?.applyExclusions !== false;

  await walk(
    root,
    [],
    included,
    (count) => {
      excludedFileCount += count;
    },
    applyExclusions,
  );

  included.sort((a, b) => a.localeCompare(b));

  return {
    included,
    includedFileCount: included.length,
    excludedFileCount,
  };
}

async function walk(
  current: string,
  relativeParts: string[],
  included: string[],
  addExcluded: (count: number) => void,
  applyExclusions: boolean,
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    const parts = [...relativeParts, entry.name];

    let isSymlink = entry.isSymbolicLink();
    let isDirectory = entry.isDirectory();
    let isFile = entry.isFile();

    if (isSymlink) {
      try {
        const target = await fs.stat(absolute);
        isDirectory = target.isDirectory();
        isFile = target.isFile();
      } catch {
        addExcluded(1);
        continue;
      }
      // Do not follow directory symlinks (matches previous glob follow:false).
      if (isDirectory) {
        addExcluded(await countFilesDeep(absolute));
        continue;
      }
    }

    if (isDirectory) {
      if (applyExclusions && (await shouldExcludeDirectory(parts, absolute))) {
        addExcluded(await countFilesDeep(absolute));
        continue;
      }
      await walk(absolute, parts, included, addExcluded, applyExclusions);
      continue;
    }

    if (!isFile) {
      continue;
    }

    if (applyExclusions && shouldExcludeFile(entry.name)) {
      addExcluded(1);
      continue;
    }

    included.push(parts.join('/'));
  }
}

export async function shouldExcludeDirectory(
  relativeParts: string[],
  absolutePath: string,
): Promise<boolean> {
  const name = relativeParts[relativeParts.length - 1];
  if (!name) return false;

  if (ALWAYS_EXCLUDE_DIR_NAMES.has(name)) {
    return true;
  }

  if (name.endsWith('.egg-info')) {
    return true;
  }

  const parent = relativeParts.length >= 2 ? relativeParts[relativeParts.length - 2]! : '';
  const underSource = SOURCE_DIR_NAMES.has(parent);

  if (name === 'venv') {
    if (relativeParts.length === 1) {
      return true;
    }
    return isPythonVirtualenvDirectory(absolutePath);
  }

  if (ENV_DIR_NAMES.has(name)) {
    if (underSource) {
      return false;
    }
    return isPythonVirtualenvDirectory(absolutePath);
  }

  if (AMBIGUOUS_ARTIFACT_DIR_NAMES.has(name)) {
    if (underSource) {
      return false;
    }
    return true;
  }

  return false;
}

export function shouldExcludeFile(fileName: string): boolean {
  if (
    fileName.endsWith('.pyc') ||
    fileName.endsWith('.pyo') ||
    fileName.endsWith('.pyd')
  ) {
    return true;
  }

  if (fileName === '.coverage') {
    return true;
  }

  return isSecretEnvFile(fileName);
}

export function isSecretEnvFile(fileName: string): boolean {
  if (fileName === '.env' || fileName === '.env.local') {
    return true;
  }

  if (fileName === '.env.example' || fileName === '.env.sample') {
    return false;
  }

  return /^\.env\..+\.local$/.test(fileName);
}

async function isPythonVirtualenvDirectory(absolutePath: string): Promise<boolean> {
  const markers = [
    'pyvenv.cfg',
    path.join('bin', 'activate'),
    path.join('Scripts', 'activate'),
    path.join('Scripts', 'Activate.ps1'),
  ];

  for (const marker of markers) {
    try {
      await fs.access(path.join(absolutePath, marker));
      return true;
    } catch {
      // keep looking
    }
  }

  return false;
}

async function countFilesDeep(absolutePath: string): Promise<number> {
  let count = 0;
  let entries;

  try {
    entries = await fs.readdir(absolutePath, { withFileTypes: true });
  } catch {
    return 0;
  }

  for (const entry of entries) {
    const child = path.join(absolutePath, entry.name);
    if (entry.isSymbolicLink()) {
      continue;
    }
    if (entry.isDirectory()) {
      count += await countFilesDeep(child);
    } else if (entry.isFile()) {
      count += 1;
    }
  }

  return count;
}

/**
 * Remove excluded artifacts from an extracted project so Docker COPY and
 * later pipeline stages never see node_modules, venvs, or secrets — even
 * when the archive was not created by the Publy CLI.
 */
export async function sanitizeProjectTree(
  projectRoot: string,
  options?: { collectExcludedPaths?: boolean },
): Promise<SanitizationResult> {
  const root = path.resolve(projectRoot);
  const total = await planProjectPackaging(root, { applyExclusions: false });
  const planned = await planProjectPackaging(root);
  const kept = new Set(planned.included);
  const contextualIgnorePaths = await collectContextualIgnorePaths(root);

  let excludedPaths: string[] | undefined;
  if (options?.collectExcludedPaths) {
    excludedPaths = total.included.filter((relative) => !kept.has(relative));
  }

  let includedBytes = 0;
  for (const relative of planned.included) {
    try {
      const stats = await fs.stat(path.join(root, ...relative.split('/')));
      includedBytes += stats.size;
    } catch {
      // File vanished between plan and stat; skip.
    }
  }

  await removeExcluded(root, []);

  return {
    included: planned.included,
    includedFileCount: planned.includedFileCount,
    excludedFileCount: planned.excludedFileCount,
    totalFileCount: total.includedFileCount,
    includedBytes,
    excludedPaths,
    contextualIgnorePaths,
  };
}

async function removeExcluded(
  current: string,
  relativeParts: string[],
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const absolute = path.join(current, entry.name);
    const parts = [...relativeParts, entry.name];

    if (entry.isSymbolicLink()) {
      try {
        const target = await fs.stat(absolute);
        if (target.isDirectory()) {
          if (await shouldExcludeDirectory(parts, absolute)) {
            await fs.unlink(absolute);
            continue;
          }
          // Do not follow directory symlinks into the project tree.
          await fs.unlink(absolute);
          continue;
        }
        if (target.isFile() && shouldExcludeFile(entry.name)) {
          await fs.unlink(absolute);
        }
      } catch {
        await fs.unlink(absolute).catch(() => undefined);
      }
      continue;
    }

    if (entry.isDirectory()) {
      if (await shouldExcludeDirectory(parts, absolute)) {
        await fs.rm(absolute, { recursive: true, force: true });
        continue;
      }
      await removeExcluded(absolute, parts);
      continue;
    }

    if (entry.isFile() && shouldExcludeFile(entry.name)) {
      await fs.unlink(absolute);
    }
  }
}

/**
 * Static dockerignore patterns for artifacts that are never application source.
 * Contextual paths (root build/, real venvs named env/) are appended per project.
 */
export const STATIC_DOCKERIGNORE_PATTERNS = [
  'node_modules',
  '**/node_modules',
  '.git',
  '**/.git',
  '.venv',
  '**/.venv',
  '__pycache__',
  '**/__pycache__',
  '.next',
  '**/.next',
  '.turbo',
  '**/.turbo',
  '.pytest_cache',
  '**/.pytest_cache',
  '.mypy_cache',
  '**/.mypy_cache',
  '.ruff_cache',
  '**/.ruff_cache',
  '.tox',
  '**/.tox',
  '.nox',
  '**/.nox',
  '.ipynb_checkpoints',
  '**/.ipynb_checkpoints',
  'htmlcov',
  '**/htmlcov',
  'site-packages',
  '**/site-packages',
  '.vercel',
  '**/.vercel',
  '*.pyc',
  '*.pyo',
  '*.pyd',
  '*.egg-info',
  '**/*.egg-info',
  '.coverage',
  '.env',
  '**/.env',
  '.env.local',
  '**/.env.local',
  '.env.*.local',
  '**/.env.*.local',
] as const;

function sourceKeepPatterns(): string[] {
  const patterns: string[] = [
    '!.env.example',
    '!**/.env.example',
    '!.env.sample',
    '!**/.env.sample',
  ];

  for (const source of SOURCE_DIR_NAMES) {
    for (const ambiguous of AMBIGUOUS_ARTIFACT_DIR_NAMES) {
      patterns.push(`!${source}/${ambiguous}`, `!${source}/${ambiguous}/**`);
    }
    for (const envName of ENV_DIR_NAMES) {
      patterns.push(`!${source}/${envName}`, `!${source}/${envName}/**`);
    }
  }

  return patterns;
}

export async function collectContextualIgnorePaths(
  projectRoot: string,
): Promise<string[]> {
  const root = path.resolve(projectRoot);
  const paths: string[] = [];
  await collectContextual(root, [], paths);
  paths.sort((a, b) => a.localeCompare(b));
  return paths;
}

async function collectContextual(
  current: string,
  relativeParts: string[],
  paths: string[],
): Promise<void> {
  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isSymbolicLink() || !entry.isDirectory()) {
      continue;
    }

    const absolute = path.join(current, entry.name);
    const parts = [...relativeParts, entry.name];
    const relative = parts.join('/');

    if (await shouldExcludeDirectory(parts, absolute)) {
      if (
        !ALWAYS_EXCLUDE_DIR_NAMES.has(entry.name) &&
        !entry.name.endsWith('.egg-info')
      ) {
        paths.push(relative);
      }
      continue;
    }

    await collectContextual(absolute, parts, paths);
  }
}

export function renderDockerignore(contextualPaths: string[] = []): string {
  const lines = [
    DOCKERIGNORE_BEGIN,
    '# Generated by Publy. Applied even when the upload archive was not sanitized.',
    ...STATIC_DOCKERIGNORE_PATTERNS,
  ];

  for (const relative of contextualPaths) {
    lines.push(relative, `${relative}/**`);
  }

  lines.push(...sourceKeepPatterns(), DOCKERIGNORE_END);
  return `${lines.join('\n')}\n`;
}

export async function writeDeploymentDockerignore(
  projectRoot: string,
  contextualPaths?: string[],
): Promise<string> {
  const dockerignorePath = path.join(path.resolve(projectRoot), '.dockerignore');
  const contextual =
    contextualPaths ?? (await collectContextualIgnorePaths(projectRoot));
  const publySection = renderDockerignore(contextual);

  let existing = '';
  try {
    existing = await fs.readFile(dockerignorePath, 'utf8');
  } catch {
    existing = '';
  }

  const stripped = stripPublyDockerignoreSection(existing).trimEnd();
  const contents = stripped
    ? `${stripped}\n\n${publySection}`
    : publySection;

  await fs.writeFile(dockerignorePath, contents, 'utf8');
  return contents;
}

function stripPublyDockerignoreSection(contents: string): string {
  const begin = contents.indexOf(DOCKERIGNORE_BEGIN);
  const end = contents.indexOf(DOCKERIGNORE_END);
  if (begin === -1 || end === -1 || end < begin) {
    return contents;
  }

  const after = contents.slice(end + DOCKERIGNORE_END.length);
  return `${contents.slice(0, begin).trimEnd()}\n${after}`.trimEnd();
}

export function formatByteSize(bytes: number): string {
  if (bytes < 1_024) {
    return `${bytes} B`;
  }

  if (bytes < 1_024 * 1_024) {
    return `${(bytes / 1_024).toFixed(1)} KB`;
  }

  return `${(bytes / (1_024 * 1_024)).toFixed(1)} MB`;
}
