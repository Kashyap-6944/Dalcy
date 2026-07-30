/**
 * Project analyzer service.
 *
 * Responsibility: inspect an extracted project directory (read-only) and infer
 * framework, language, runtime, package manager, build/start commands, and
 * default port. Never executes user code, writes files, or builds images.
 *
 * Extension point: add a detector in `detectNodeFramework` / `detectPythonFramework`
 * and matching build/start/port defaults — Docker/deploy milestones consume this
 * metadata without needing to re-inspect the tree.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { deploymentLog } from './deployment-log.service';

/** Supported framework identifiers returned by the analyzer. */
export type ProjectFramework =
  | 'nextjs'
  | 'react-vite'
  | 'express'
  | 'nestjs'
  | 'fastify'
  | 'fastapi'
  | 'flask'
  | 'unknown';

export type ProjectLanguage = 'typescript' | 'javascript' | 'python' | 'unknown';
export type ProjectRuntime = 'node' | 'python' | 'unknown';
export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun' | 'pip' | 'unknown';
export type AnalysisConfidence = 'high' | 'medium' | 'low';

/** Structured metadata describing how Publy should later build and run a project. */
export type ProjectAnalysis = {
  framework: ProjectFramework;
  language: ProjectLanguage;
  runtime: ProjectRuntime;
  packageManager: PackageManager;
  buildCommand: string;
  startCommand: string;
  port: number;
  confidence: AnalysisConfidence;
};

type PackageJson = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  main?: string;
};

/**
 * Read-only project inspector. Safe to call repeatedly; performs no mutations.
 */
export class ProjectAnalyzerService {
  /**
   * Analyzes `projectPath` (typically uploads/{deploymentId}/project/).
   */
  async analyze(
    projectPath: string,
    deploymentId?: string,
  ): Promise<ProjectAnalysis> {
    const root = path.resolve(projectPath);
    if (deploymentId) {
      deploymentLog.write({
        deploymentId,
        source: 'ANALYZER',
        level: 'INFO',
        message: 'Analyzing project structure.',
      });
    }

    try {
      await assertDirectory(root);

      const packageJson = await readPackageJson(root);
      const requirementsTxt = await readTextFile(root, 'requirements.txt');
      const hasTsconfig = await pathExists(path.join(root, 'tsconfig.json'));
      const hasPyproject = await pathExists(path.join(root, 'pyproject.toml'));

      let analysis: ProjectAnalysis;

      if (packageJson) {
        analysis = await analyzeNodeProject(root, packageJson, hasTsconfig);
      } else if (requirementsTxt !== null || hasPyproject) {
        analysis = analyzePythonProject(requirementsTxt ?? '', hasPyproject);
      } else {
        analysis = {
          framework: 'unknown',
          language: 'unknown',
          runtime: 'unknown',
          packageManager: 'unknown',
          buildCommand: '',
          startCommand: '',
          port: 3000,
          confidence: 'low',
        };
      }

      if (deploymentId) {
        deploymentLog.write({
          deploymentId,
          source: 'ANALYZER',
          level: 'SUCCESS',
          message: `Detected ${analysis.framework} (${analysis.language}, ${analysis.packageManager}).`,
        });
      }
      return analysis;
    } catch (error) {
      if (deploymentId) {
        deploymentLog.write({
          deploymentId,
          source: 'ANALYZER',
          level: 'ERROR',
          message:
            error instanceof Error ? error.message : 'Project analysis failed.',
        });
      }
      throw error;
    }
  }
}

/** Shared singleton used by the upload pipeline and future deploy milestones. */
export const projectAnalyzer = new ProjectAnalyzerService();

async function analyzeNodeProject(
  root: string,
  packageJson: PackageJson,
  hasTsconfig: boolean,
): Promise<ProjectAnalysis> {
  const deps = {
    ...packageJson.dependencies,
    ...packageJson.devDependencies,
  };

  const framework = detectNodeFramework(deps);
  const packageManager = await detectNodePackageManager(root);
  const language: ProjectLanguage = hasTsconfig ? 'typescript' : 'javascript';
  const buildCommand = resolveNodeBuildCommand(framework, packageManager);
  const { startCommand, inferred } = await resolveNodeStartCommand(
    framework,
    packageJson,
    packageManager,
    root,
  );
  const port = resolvePort(framework);

  let confidence: AnalysisConfidence = 'low';
  if (framework !== 'unknown') {
    // Explicit start script → high; otherwise inferred defaults → medium.
    confidence = packageJson.scripts?.start ? 'high' : inferred ? 'medium' : 'high';
  }

  return {
    framework,
    language,
    runtime: 'node',
    packageManager,
    buildCommand,
    startCommand,
    port,
    confidence,
  };
}

function analyzePythonProject(requirementsTxt: string, hasPyproject: boolean): ProjectAnalysis {
  const framework = detectPythonFramework(requirementsTxt, hasPyproject);
  const { startCommand, inferred } = resolvePythonStartCommand(framework);
  const port = resolvePort(framework);

  let confidence: AnalysisConfidence = 'low';
  if (framework !== 'unknown') {
    confidence = inferred ? 'medium' : 'high';
  }

  return {
    framework,
    language: 'python',
    runtime: 'python',
    packageManager: 'pip',
    buildCommand: '',
    startCommand,
    port,
    confidence,
  };
}

/**
 * More specific frameworks win. Order matters: Next/Nest before generic Vite/Express.
 */
function detectNodeFramework(deps: Record<string, string>): ProjectFramework {
  if (hasDependency(deps, 'next')) {
    return 'nextjs';
  }

  if (hasDependency(deps, '@nestjs/core') || hasDependency(deps, '@nestjs/common')) {
    return 'nestjs';
  }

  if (hasDependency(deps, 'fastify')) {
    return 'fastify';
  }

  if (hasDependency(deps, 'express')) {
    return 'express';
  }

  if (hasDependency(deps, 'vite') && hasDependency(deps, 'react')) {
    return 'react-vite';
  }

  if (hasDependency(deps, 'vite')) {
    return 'react-vite';
  }

  return 'unknown';
}

function detectPythonFramework(requirementsTxt: string, hasPyproject: boolean): ProjectFramework {
  const normalized = requirementsTxt.toLowerCase();

  if (normalized.includes('fastapi')) {
    return 'fastapi';
  }

  if (normalized.includes('flask')) {
    return 'flask';
  }

  // pyproject present but no clear framework signal in requirements.txt
  if (hasPyproject) {
    return 'unknown';
  }

  return 'unknown';
}

async function detectNodePackageManager(root: string): Promise<PackageManager> {
  if (await pathExists(path.join(root, 'pnpm-lock.yaml'))) {
    return 'pnpm';
  }

  if (await pathExists(path.join(root, 'yarn.lock'))) {
    return 'yarn';
  }

  if (await pathExists(path.join(root, 'bun.lockb')) || (await pathExists(path.join(root, 'bun.lock')))) {
    return 'bun';
  }

  if (await pathExists(path.join(root, 'package-lock.json'))) {
    return 'npm';
  }

  // Default when package.json exists but no lockfile — npm is the safest baseline.
  return 'npm';
}

function resolveNodeBuildCommand(
  framework: ProjectFramework,
  packageManager: PackageManager,
): string {
  switch (framework) {
    case 'nextjs':
    case 'react-vite':
    case 'nestjs':
      return formatRunCommand(packageManager, 'build');
    case 'express':
    case 'fastify':
      return '';
    default:
      return '';
  }
}

async function resolveNodeStartCommand(
  framework: ProjectFramework,
  packageJson: PackageJson,
  packageManager: PackageManager,
  root: string,
): Promise<{ startCommand: string; inferred: boolean }> {
  if (packageJson.scripts?.start) {
    return {
      startCommand: formatRunCommand(packageManager, 'start'),
      inferred: false,
    };
  }

  switch (framework) {
    case 'nextjs':
      return { startCommand: 'next start', inferred: true };
    case 'react-vite':
      return { startCommand: formatRunCommand(packageManager, 'preview'), inferred: true };
    case 'nestjs':
      return { startCommand: 'node dist/main.js', inferred: true };
    case 'express':
    case 'fastify': {
      const entry = await inferNodeEntry(root, packageJson);
      return {
        startCommand: entry ? `node ${entry}` : 'node server.js',
        inferred: true,
      };
    }
    default:
      return { startCommand: '', inferred: true };
  }
}

function resolvePythonStartCommand(
  framework: ProjectFramework,
): { startCommand: string; inferred: boolean } {
  switch (framework) {
    case 'fastapi':
      return {
        startCommand: 'uvicorn main:app --host 0.0.0.0 --port 8000',
        inferred: true,
      };
    case 'flask':
      return {
        startCommand: 'flask run --host=0.0.0.0 --port=5000',
        inferred: true,
      };
    default:
      return { startCommand: '', inferred: true };
  }
}

function resolvePort(framework: ProjectFramework): number {
  switch (framework) {
    case 'nextjs':
      return 3000;
    case 'react-vite':
      return 5173;
    case 'express':
    case 'nestjs':
    case 'fastify':
      return 3000;
    case 'fastapi':
      return 8000;
    case 'flask':
      return 5000;
    default:
      return 3000;
  }
}

function formatRunCommand(packageManager: PackageManager, script: string): string {
  switch (packageManager) {
    case 'pnpm':
      return `pnpm ${script}`;
    case 'yarn':
      return `yarn ${script}`;
    case 'bun':
      return `bun run ${script}`;
    case 'npm':
    default:
      return `npm run ${script}`;
  }
}

async function inferNodeEntry(root: string, packageJson: PackageJson): Promise<string | null> {
  if (packageJson.main) {
    return packageJson.main.replace(/^\.\//, '');
  }

  const candidates = ['server.js', 'index.js', 'app.js', 'main.js', 'server.ts', 'index.ts', 'app.ts'];

  for (const candidate of candidates) {
    if (await pathExists(path.join(root, candidate))) {
      // Prefer compiled/JS entry for start; if only .ts exists, still surface it
      // so later milestones can decide how to run it.
      return candidate;
    }
  }

  return null;
}

function hasDependency(deps: Record<string, string>, name: string): boolean {
  return Object.prototype.hasOwnProperty.call(deps, name);
}

async function readPackageJson(root: string): Promise<PackageJson | null> {
  const filePath = path.join(root, 'package.json');

  if (!(await pathExists(filePath))) {
    return null;
  }

  try {
    const raw = await fs.readFile(filePath, 'utf8');
    // Strip UTF-8 BOM (common on Windows-created files) before parsing.
    const normalized = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    return JSON.parse(normalized) as PackageJson;
  } catch {
    return null;
  }
}

async function readTextFile(root: string, fileName: string): Promise<string | null> {
  const filePath = path.join(root, fileName);

  if (!(await pathExists(filePath))) {
    return null;
  }

  try {
    return await fs.readFile(filePath, 'utf8');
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

async function assertDirectory(target: string): Promise<void> {
  const stats = await fs.stat(target);

  if (!stats.isDirectory()) {
    throw new Error(`Project path is not a directory: ${target}`);
  }
}
