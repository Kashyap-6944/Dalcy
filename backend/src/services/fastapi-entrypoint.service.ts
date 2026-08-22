/**
 * Static FastAPI / ASGI entrypoint discovery.
 *
 * Read-only: scans likely Python modules for FastAPI() assignments.
 * Never executes project code.
 */
import fs from 'node:fs/promises';
import path from 'node:path';

export type AsgiEntrypoint = {
  /** Dotted module path suitable for uvicorn (e.g. src.main). */
  module: string;
  /** ASGI object name (e.g. app). */
  object: string;
  /** Project-relative file path using forward slashes. */
  relativePath: string;
};

export type AsgiDiscoveryResult =
  | { status: 'found'; entrypoint: AsgiEntrypoint }
  | {
      status: 'ambiguous';
      candidates: AsgiEntrypoint[];
      message: string;
    }
  | { status: 'none'; message: string };

const SKIP_DIR_NAMES = new Set([
  '.git',
  '.venv',
  'venv',
  'env',
  '.env',
  '__pycache__',
  '.mypy_cache',
  '.pytest_cache',
  '.ruff_cache',
  'node_modules',
  'dist',
  'build',
  '.tox',
  'site-packages',
]);

/** Conventional file basenames, highest priority first. */
const ENTRY_FILE_NAMES = [
  'main.py',
  'app.py',
  'server.py',
  'api.py',
  'application.py',
] as const;

/** Conventional package directories to search (after root files). */
const PACKAGE_DIRS = ['src', 'app', 'api', 'backend'] as const;

/** Preferred ASGI object names when multiple appear in one file. */
const OBJECT_PRIORITY = ['app', 'application', 'api'] as const;

const FASTAPI_ASSIGNMENT =
  /^\s*(app|application|api)\s*=\s*(?:fastapi\.)?FastAPI\s*\(/gm;

const HAS_FASTAPI_IMPORT =
  /(?:from\s+fastapi\s+import\s+[^;\n]*\bFastAPI\b|import\s+fastapi\b)/;

/**
 * Discover a single runnable uvicorn target for a FastAPI project.
 *
 * Priority:
 * 1. Explicit publy.json "asgi" (or runtime.asgi)
 * 2. Procfile web process with uvicorn
 * 3. Conventional file locations + static FastAPI() inspection
 */
export async function discoverFastapiAsgiEntrypoint(
  projectRoot: string,
): Promise<AsgiDiscoveryResult> {
  const root = path.resolve(projectRoot);

  const configured = await readConfiguredAsgi(root);
  if (configured) {
    return { status: 'found', entrypoint: configured };
  }

  const fromProcfile = await readProcfileAsgi(root);
  if (fromProcfile) {
    return { status: 'found', entrypoint: fromProcfile };
  }

  const candidates: AsgiEntrypoint[] = [];
  const seen = new Set<string>();

  for (const relativePath of await listCandidatePythonFiles(root)) {
    const absolute = path.join(root, ...relativePath.split('/'));
    const objects = await detectFastapiObjects(absolute);
    if (objects.length === 0) continue;

    const module = filePathToModule(relativePath);
    if (!module) continue;

    const object = pickPreferredObject(objects);
    const key = `${module}:${object}`;
    if (seen.has(key)) continue;
    seen.add(key);
    candidates.push({ module, object, relativePath });
  }

  if (candidates.length === 0) {
    return {
      status: 'none',
      message:
        'Publy detected FastAPI dependencies but could not identify an ASGI application. Looked for FastAPI() assignments in main.py, app.py, server.py, api.py, application.py under the project root and common packages (src/, app/, api/, backend/).',
    };
  }

  if (candidates.length === 1) {
    return { status: 'found', entrypoint: candidates[0]! };
  }

  // Prefer a single clear conventional winner (root main.py beats nested).
  const ranked = [...candidates].sort(compareEntrypointPriority);
  const best = ranked[0]!;
  const second = ranked[1]!;
  if (compareEntrypointPriority(best, second) < 0) {
    return { status: 'found', entrypoint: best };
  }

  const labels = ranked.map((c) => `${c.module}:${c.object}`);
  return {
    status: 'ambiguous',
    candidates: ranked,
    message: [
      'Multiple FastAPI entrypoints were detected:',
      ...labels.map((label) => `  - ${label}`),
      '',
      'Publy could not determine which one is intended.',
      'Set publy.json "asgi" to the uvicorn target (for example "app.main:app").',
    ].join('\n'),
  };
}

export function formatUvicornStartCommand(
  entrypoint: AsgiEntrypoint,
  port: number,
): string {
  return `uvicorn ${entrypoint.module}:${entrypoint.object} --host 0.0.0.0 --port ${port}`;
}

async function readConfiguredAsgi(
  root: string,
): Promise<AsgiEntrypoint | null> {
  const parsed = await readJsonIfPresent(path.join(root, 'publy.json'));
  if (!parsed || typeof parsed !== 'object') return null;

  const record = parsed as Record<string, unknown>;
  const runtime =
    record.runtime && typeof record.runtime === 'object'
      ? (record.runtime as Record<string, unknown>)
      : null;

  const raw =
    typeof record.asgi === 'string'
      ? record.asgi
      : typeof runtime?.asgi === 'string'
        ? runtime.asgi
        : null;

  if (!raw) return null;
  return parseAsgiTarget(raw.trim(), 'publy.json');
}

async function readProcfileAsgi(root: string): Promise<AsgiEntrypoint | null> {
  let raw: string;
  try {
    raw = await fs.readFile(path.join(root, 'Procfile'), 'utf8');
  } catch {
    return null;
  }

  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const match = trimmed.match(
      /^(?:web|api|worker)?\s*:\s*.*\buvicorn\s+(\S+)/i,
    );
    if (!match?.[1]) continue;
    const target = match[1].split(/\s+/)[0];
    if (!target || !target.includes(':')) continue;
    return parseAsgiTarget(target, 'Procfile');
  }

  return null;
}

function parseAsgiTarget(
  target: string,
  source: string,
): AsgiEntrypoint | null {
  const cleaned = target.replace(/^["']|["']$/g, '');
  const sep = cleaned.lastIndexOf(':');
  if (sep <= 0 || sep === cleaned.length - 1) return null;

  const module = cleaned.slice(0, sep).trim();
  const object = cleaned.slice(sep + 1).trim();
  if (!/^[A-Za-z_][\w.]*$/.test(module) || !/^[A-Za-z_]\w*$/.test(object)) {
    return null;
  }

  return {
    module,
    object,
    relativePath: `${source}:${cleaned}`,
  };
}

async function listCandidatePythonFiles(root: string): Promise<string[]> {
  const results: string[] = [];

  for (const name of ENTRY_FILE_NAMES) {
    if (await pathExists(path.join(root, name))) {
      results.push(name);
    }
  }

  for (const dir of PACKAGE_DIRS) {
    for (const name of ENTRY_FILE_NAMES) {
      const relative = `${dir}/${name}`;
      if (await pathExists(path.join(root, dir, name))) {
        results.push(relative);
      }
    }
  }

  // Bounded extra scan: depth ≤ 2, conventional names only, skip junk dirs.
  await walkForEntryFiles(root, root, 0, 2, results);

  return [...new Set(results)];
}

async function walkForEntryFiles(
  root: string,
  current: string,
  depth: number,
  maxDepth: number,
  out: string[],
): Promise<void> {
  if (depth > maxDepth) return;

  let entries;
  try {
    entries = await fs.readdir(current, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.') && entry.name !== '.') {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      if (entry.isDirectory()) continue;
    }
    if (entry.isDirectory()) {
      if (SKIP_DIR_NAMES.has(entry.name)) continue;
      await walkForEntryFiles(
        root,
        path.join(current, entry.name),
        depth + 1,
        maxDepth,
        out,
      );
      continue;
    }
    if (!entry.isFile()) continue;
    if (!(ENTRY_FILE_NAMES as readonly string[]).includes(entry.name)) continue;

    const absolute = path.join(current, entry.name);
    const relative = path.relative(root, absolute).split(path.sep).join('/');
    if (!out.includes(relative)) {
      out.push(relative);
    }
  }
}

async function detectFastapiObjects(filePath: string): Promise<string[]> {
  let source: string;
  try {
    source = await fs.readFile(filePath, 'utf8');
  } catch {
    return [];
  }

  // Strip UTF-8 BOM if present.
  if (source.charCodeAt(0) === 0xfeff) {
    source = source.slice(1);
  }

  if (!HAS_FASTAPI_IMPORT.test(source) && !/\bFastAPI\s*\(/.test(source)) {
    return [];
  }

  const found = new Set<string>();
  FASTAPI_ASSIGNMENT.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = FASTAPI_ASSIGNMENT.exec(source)) !== null) {
    found.add(match[1]!);
  }

  return [...found];
}

function pickPreferredObject(objects: string[]): string {
  for (const preferred of OBJECT_PRIORITY) {
    if (objects.includes(preferred)) return preferred;
  }
  return objects[0]!;
}

function filePathToModule(relativePath: string): string | null {
  if (!relativePath.endsWith('.py')) return null;
  const withoutExt = relativePath.slice(0, -3);
  const parts = withoutExt.split('/').filter(Boolean);
  if (parts.some((part) => !/^[A-Za-z_][\w]*$/.test(part))) {
    return null;
  }
  if (parts[parts.length - 1] === '__init__') {
    parts.pop();
  }
  if (parts.length === 0) return null;
  return parts.join('.');
}

function compareEntrypointPriority(a: AsgiEntrypoint, b: AsgiEntrypoint): number {
  return entrypointRank(a) - entrypointRank(b);
}

function entrypointRank(entrypoint: AsgiEntrypoint): number {
  const file = entrypoint.relativePath;
  const base = path.posix.basename(file);
  const dir = path.posix.dirname(file);
  const fileIndex = ENTRY_FILE_NAMES.indexOf(
    base as (typeof ENTRY_FILE_NAMES)[number],
  );
  const fileScore = fileIndex === -1 ? 50 : fileIndex;

  // Root entry files win over nested packages. Nested conventional packages
  // (src/, app/, api/, backend/) share the same dir score so equally plausible
  // candidates stay ambiguous instead of silently preferring PACKAGE_DIRS order.
  let dirScore = 10;
  if (dir === '.') {
    dirScore = 0;
  } else if (
    PACKAGE_DIRS.includes(dir as (typeof PACKAGE_DIRS)[number])
  ) {
    dirScore = 1;
  } else {
    dirScore = 20 + dir.split('/').length;
  }

  const objectIndex = OBJECT_PRIORITY.indexOf(
    entrypoint.object as (typeof OBJECT_PRIORITY)[number],
  );
  const objectScore = objectIndex === -1 ? 5 : objectIndex;

  return dirScore * 100 + fileScore * 10 + objectScore;
}

async function readJsonIfPresent(filePath: string): Promise<unknown | null> {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const normalized = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    return JSON.parse(normalized) as unknown;
  } catch {
    return null;
  }
}

async function pathExists(target: string): Promise<boolean> {
  try {
    await fs.access(target);
    return true;
  } catch {
    return false;
  }
}
