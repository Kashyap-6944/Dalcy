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
import {
  discoverFastapiAsgiEntrypoint,
  formatUvicornStartCommand,
} from './fastapi-entrypoint.service';
import { isYarnBerryLockfile } from './node-package-manager.service';

/** Supported framework identifiers returned by the analyzer. */
export type ProjectFramework =
  | 'nextjs'
  | 'react-vite'
  | 'vue-cli'
  | 'express'
  | 'express-vite'
  | 'nestjs'
  | 'fastify'
  | 'fastapi'
  | 'flask'
  | 'flask-spa'
  | 'unknown';

export type ProjectLanguage = 'typescript' | 'javascript' | 'python' | 'unknown';
export type ProjectRuntime = 'node' | 'python' | 'unknown';
export type PackageManager = 'pnpm' | 'npm' | 'yarn' | 'bun' | 'pip' | 'unknown';
export type AnalysisConfidence = 'high' | 'medium' | 'low';

/** Conventional nested role (never inferred from examples/packages/). */
export type NestedAppRole = 'frontend' | 'backend' | 'standalone';

export type NestedApplication = {
  directory: string;
  role: NestedAppRole;
  framework: ProjectFramework;
  language: ProjectLanguage;
  runtime: ProjectRuntime;
  packageManager: PackageManager;
  packageManagerField?: string | null;
  yarnBerry?: boolean;
  installCommand?: string;
  buildCommand: string;
  startCommand: string;
  port: number;
  confidence: AnalysisConfidence;
  asgiEntrypoint?: string;
  asgiDiscoveryError?: string;
};

export type ProjectStructureLayout =
  | 'root'
  | 'nested-single'
  | 'frontend-backend'
  | 'ambiguous';

export type ProjectStructure = {
  layout: ProjectStructureLayout;
  applications: NestedApplication[];
};

/** Structured metadata describing how Publy should later build and run a project. */
export type ProjectAnalysis = {
  framework: ProjectFramework;
  language: ProjectLanguage;
  runtime: ProjectRuntime;
  packageManager: PackageManager;
  /** Raw package.json "packageManager" field (e.g. pnpm@9.15.0). */
  packageManagerField?: string | null;
  /** Yarn lockfile is Berry (`__metadata`) when packageManager is yarn. */
  yarnBerry?: boolean;
  /** When set, planner prefers this over package-manager defaults (monorepos). */
  installCommand?: string;
  buildCommand: string;
  startCommand: string;
  port: number;
  confidence: AnalysisConfidence;
  /** Uvicorn target when framework is FastAPI (e.g. app.main:app). */
  asgiEntrypoint?: string;
  /** Why FastAPI ASGI discovery failed or was ambiguous (for planner UX). */
  asgiDiscoveryError?: string;
  /** Nested layout metadata when apps are not at the archive root. */
  structure?: ProjectStructure;
  /** Relative directory of the primary app (nested-single). */
  applicationDirectory?: string;
  /** Relative frontend directory (frontend-backend / flask-spa). */
  frontendDirectory?: string;
  /** Relative backend directory (frontend-backend / flask-spa). */
  backendDirectory?: string;
  /**
   * Clear explanation when conventional nested apps were found but Publy
   * cannot safely choose a deployment target (ambiguous / unsupported pair).
   */
  discoveryError?: string;
};

type PackageJson = {
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  main?: string;
  packageManager?: string;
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
        analysis = await analyzePythonProject(
          root,
          requirementsTxt ?? '',
          hasPyproject,
          deploymentId,
        );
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
          structure: { layout: 'root', applications: [] },
        };
      }

      // Root had no runnable manifest — try conventional nested app dirs only.
      if (isEmptyUnknownAnalysis(analysis)) {
        const nested = await discoverConventionalApplications(root, deploymentId);
        if (nested) {
          analysis = nested;
        }
      }

      if (deploymentId) {
        deploymentLog.write({
          deploymentId,
          source: 'ANALYZER',
          level: 'SUCCESS',
          message: `Detected ${analysis.framework} (${analysis.language}, ${analysis.packageManager}).`,
        });
        if (analysis.structure && analysis.structure.layout !== 'root') {
          deploymentLog.write({
            deploymentId,
            source: 'ANALYZER',
            level: 'INFO',
            message: formatNestedStructureLog(analysis),
          });
        }
        if (analysis.discoveryError) {
          deploymentLog.write({
            deploymentId,
            source: 'ANALYZER',
            level: 'WARNING',
            message: analysis.discoveryError,
          });
        }
        if (
          analysis.runtime === 'node' &&
          analysis.packageManager !== 'unknown'
        ) {
          const versionHint = analysis.packageManagerField
            ? `package.json packageManager: ${analysis.packageManagerField}`
            : analysis.packageManager === 'npm'
              ? 'npm is bundled with the Node image'
              : 'version will be chosen by Publy default policy';
          deploymentLog.write({
            deploymentId,
            source: 'ANALYZER',
            level: 'INFO',
            message: `Detected package manager: ${analysis.packageManager}\n${versionHint}`,
          });
        }
        if (analysis.asgiEntrypoint) {
          deploymentLog.write({
            deploymentId,
            source: 'ANALYZER',
            level: 'INFO',
            message: `Detected ASGI entrypoint: ${analysis.asgiEntrypoint}`,
          });
        }
        if (analysis.asgiDiscoveryError) {
          deploymentLog.write({
            deploymentId,
            source: 'ANALYZER',
            level: 'WARNING',
            message: analysis.asgiDiscoveryError,
          });
        }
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

  let framework = detectNodeFramework(deps);
  let monorepo: Awaited<ReturnType<typeof detectExpressViteMonorepo>> = null;

  // Root orchestrator package.json often has scripts only (client/ + server/).
  if (framework === 'unknown') {
    monorepo = await detectExpressViteMonorepo(root);
    if (monorepo) {
      framework = 'express-vite';
    }
  }

  const packageManager = await detectNodePackageManager(
    root,
    monorepo ? [monorepo.clientDir, monorepo.serverDir] : [],
  );
  const packageManagerField =
    typeof packageJson.packageManager === 'string'
      ? packageJson.packageManager.trim()
      : null;
  const yarnBerry =
    packageManager === 'yarn' ? await detectYarnBerry(root) : false;
  const language: ProjectLanguage =
    hasTsconfig || monorepo?.hasTypescript ? 'typescript' : 'javascript';
  const hasLockfile = await hasNodeLockfile(
    root,
    monorepo ? [monorepo.clientDir, monorepo.serverDir] : [],
    packageManager,
  );
  const buildCommand = resolveNodeBuildCommand(
    framework,
    packageManager,
    packageJson,
  );
  const { startCommand, inferred } = await resolveNodeStartCommand(
    framework,
    packageJson,
    packageManager,
    root,
  );
  const installCommand = resolveNodeInstallCommand(
    framework,
    packageManager,
    packageJson,
    monorepo,
    hasLockfile,
  );
  const port = resolvePort(framework);

  let confidence: AnalysisConfidence = 'low';
  if (framework !== 'unknown') {
    confidence = packageJson.scripts?.start ? 'high' : inferred ? 'medium' : 'high';
  } else if (startCommand) {
    // Runnable via package.json scripts / main — not a known framework.
    confidence = packageJson.scripts?.start ? 'medium' : 'low';
  }

  return {
    framework,
    language,
    runtime: 'node',
    packageManager,
    packageManagerField,
    yarnBerry,
    installCommand,
    buildCommand,
    startCommand,
    port,
    confidence,
  };
}

async function analyzePythonProject(
  root: string,
  requirementsTxt: string,
  hasPyproject: boolean,
  deploymentId?: string,
): Promise<ProjectAnalysis> {
  const framework = detectPythonFramework(requirementsTxt, hasPyproject);
  const port = resolvePort(framework);

  if (framework === 'fastapi') {
    const discovery = await discoverFastapiAsgiEntrypoint(root);

    if (discovery.status === 'found') {
      const target = `${discovery.entrypoint.module}:${discovery.entrypoint.object}`;
      return {
        framework,
        language: 'python',
        runtime: 'python',
        packageManager: 'pip',
        buildCommand: '',
        startCommand: formatUvicornStartCommand(discovery.entrypoint, port),
        port,
        confidence: 'high',
        asgiEntrypoint: target,
      };
    }

    if (deploymentId) {
      deploymentLog.write({
        deploymentId,
        source: 'ANALYZER',
        level: 'WARNING',
        message: discovery.message,
      });
    }

    return {
      framework,
      language: 'python',
      runtime: 'python',
      packageManager: 'pip',
      buildCommand: '',
      startCommand: '',
      port,
      confidence: 'low',
      asgiDiscoveryError: discovery.message,
    };
  }

  const { startCommand, inferred } = resolvePythonStartCommand(framework);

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

  // Vue CLI (webpack) — distinct from Vite; production uses `build` → static dist.
  if (
    hasDependency(deps, 'vue') &&
    (hasDependency(deps, '@vue/cli-service') ||
      hasDependency(deps, '@vue/cli-plugin-babel'))
  ) {
    return 'vue-cli';
  }

  return 'unknown';
}

/** High-confidence application directories only — never recursive repo walks. */
const FRONTEND_PACKAGE_DIRS = ['frontend', 'client', 'web'] as const;
const BACKEND_PACKAGE_DIRS = ['backend', 'server', 'api'] as const;
const STANDALONE_PACKAGE_DIRS = ['app'] as const;
const CLIENT_PACKAGE_DIRS = FRONTEND_PACKAGE_DIRS;
const SERVER_PACKAGE_DIRS = BACKEND_PACKAGE_DIRS;

const CONVENTIONAL_APP_DIRS = [
  ...FRONTEND_PACKAGE_DIRS,
  ...BACKEND_PACKAGE_DIRS,
  ...STANDALONE_PACKAGE_DIRS,
] as const;

function isEmptyUnknownAnalysis(analysis: ProjectAnalysis): boolean {
  return (
    analysis.framework === 'unknown' &&
    analysis.runtime === 'unknown' &&
    analysis.packageManager === 'unknown' &&
    !analysis.startCommand?.trim() &&
    !analysis.buildCommand?.trim()
  );
}

function isRunnableCandidate(analysis: ProjectAnalysis): boolean {
  if (analysis.framework !== 'unknown') {
    return true;
  }
  return Boolean(analysis.startCommand?.trim());
}

function isBuildableFrontend(app: NestedApplication): boolean {
  if (app.framework === 'nextjs') {
    // Next is its own server — not a static SPA companion for Flask/Express.
    return false;
  }
  if (
    app.framework === 'react-vite' ||
    app.framework === 'vue-cli'
  ) {
    return Boolean(app.buildCommand?.trim());
  }
  return (
    app.runtime === 'node' &&
    Boolean(app.buildCommand?.trim()) &&
    app.role === 'frontend'
  );
}

function isRunnableBackend(app: NestedApplication): boolean {
  if (
    app.framework === 'flask' ||
    app.framework === 'fastapi' ||
    app.framework === 'express' ||
    app.framework === 'fastify' ||
    app.framework === 'nestjs'
  ) {
    return true;
  }
  return (
    app.role === 'backend' &&
    Boolean(app.startCommand?.trim()) &&
    app.framework !== 'unknown'
  );
}

/**
 * Shallow scan of conventional dirs only (frontend/, backend/, …).
 * Reuses root detection rules per candidate; never walks examples/packages/.
 */
async function discoverConventionalApplications(
  root: string,
  deploymentId?: string,
): Promise<ProjectAnalysis | null> {
  const found: NestedApplication[] = [];

  for (const dir of CONVENTIONAL_APP_DIRS) {
    const abs = path.join(root, dir);
    if (!(await pathExists(abs))) {
      continue;
    }
    const stats = await fs.stat(abs);
    if (!stats.isDirectory()) {
      continue;
    }

    const local = await analyzeAtRoot(abs, deploymentId);
    if (!isRunnableCandidate(local)) {
      continue;
    }

    found.push({
      directory: dir,
      role: roleForConventionalDir(dir),
      framework: local.framework,
      language: local.language,
      runtime: local.runtime,
      packageManager: local.packageManager,
      packageManagerField: local.packageManagerField,
      yarnBerry: local.yarnBerry,
      installCommand: local.installCommand,
      buildCommand: local.buildCommand,
      startCommand: local.startCommand,
      port: local.port,
      confidence: local.confidence,
      asgiEntrypoint: local.asgiEntrypoint,
      asgiDiscoveryError: local.asgiDiscoveryError,
    });
  }

  if (found.length === 0) {
    return null;
  }

  const frontends = found.filter(
    (app) =>
      (FRONTEND_PACKAGE_DIRS as readonly string[]).includes(app.directory) &&
      isBuildableFrontend(app),
  );
  const backends = found.filter(
    (app) =>
      (BACKEND_PACKAGE_DIRS as readonly string[]).includes(app.directory) &&
      isRunnableBackend(app),
  );
  const standalones = found.filter(
    (app) =>
      (STANDALONE_PACKAGE_DIRS as readonly string[]).includes(app.directory),
  );

  // Conventional frontend + backend pair (exactly one of each).
  if (frontends.length === 1 && backends.length === 1) {
    const other = found.filter(
      (app) =>
        app.directory !== frontends[0].directory &&
        app.directory !== backends[0].directory,
    );
    if (other.length > 0) {
      return ambiguousAnalysis(found, [
        `Found a conventional frontend/backend pair (${frontends[0].directory}/ + ${backends[0].directory}/)`,
        `but also additional application candidate(s): ${other.map((a) => a.directory).join(', ')}.`,
        'Publy will not guess which apps to deploy.',
        'Smallest fix: upload only the intended application folders, or add a root package.json that orchestrates install/build/start.',
      ].join('\n'));
    }
    return composeFrontendBackendPair(frontends[0], backends[0], found);
  }

  if (frontends.length > 1 || backends.length > 1) {
    return ambiguousAnalysis(
      found,
      [
        'Multiple conventional application directories look deployable:',
        ...found.map(
          (app) =>
            `  - ${app.directory}/ (${app.framework}, ${app.packageManager})`,
        ),
        '',
        'Publy only auto-deploys a single frontend+backend pair (e.g. frontend/ + backend/) or one nested app.',
        'Smallest fix: remove or exclude extra app folders from the upload, or add a root orchestrator package.json.',
      ].join('\n'),
    );
  }

  // Exactly one nested runnable app (including app/).
  const singles = [
    ...frontends,
    ...backends,
    ...standalones.filter(isRunnableCandidateAsNested),
  ];
  // Prefer explicit single candidate from found when only one total.
  if (found.length === 1) {
    return composeNestedSingle(found[0]);
  }

  if (singles.length === 1 && frontends.length + backends.length <= 1) {
    return composeNestedSingle(singles[0]);
  }

  return ambiguousAnalysis(
    found,
    [
      'Publy found multiple nested application candidates and cannot safely choose one:',
      ...found.map(
        (app) =>
          `  - ${app.directory}/ — ${app.framework} (${app.language}, ${app.packageManager})`,
      ),
      '',
      'Smallest fix: upload a single conventional app folder, or a clear frontend/+backend/ pair.',
    ].join('\n'),
  );
}

function isRunnableCandidateAsNested(app: NestedApplication): boolean {
  if (app.framework !== 'unknown') return true;
  return Boolean(app.startCommand?.trim());
}

async function analyzeAtRoot(
  absRoot: string,
  deploymentId?: string,
): Promise<ProjectAnalysis> {
  const packageJson = await readPackageJson(absRoot);
  const requirementsTxt = await readTextFile(absRoot, 'requirements.txt');
  const hasTsconfig = await pathExists(path.join(absRoot, 'tsconfig.json'));
  const hasPyproject = await pathExists(path.join(absRoot, 'pyproject.toml'));

  if (packageJson) {
    return analyzeNodeProject(absRoot, packageJson, hasTsconfig);
  }
  if (requirementsTxt !== null || hasPyproject) {
    return analyzePythonProject(
      absRoot,
      requirementsTxt ?? '',
      hasPyproject,
      deploymentId,
    );
  }
  return {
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

function roleForConventionalDir(dir: string): NestedAppRole {
  if ((FRONTEND_PACKAGE_DIRS as readonly string[]).includes(dir)) {
    return 'frontend';
  }
  if ((BACKEND_PACKAGE_DIRS as readonly string[]).includes(dir)) {
    return 'backend';
  }
  return 'standalone';
}

function ambiguousAnalysis(
  applications: NestedApplication[],
  discoveryError: string,
): ProjectAnalysis {
  return {
    framework: 'unknown',
    language: 'unknown',
    runtime: 'unknown',
    packageManager: 'unknown',
    buildCommand: '',
    startCommand: '',
    port: 3000,
    confidence: 'low',
    structure: { layout: 'ambiguous', applications },
    discoveryError,
  };
}

function composeNestedSingle(app: NestedApplication): ProjectAnalysis {
  let installCommand = app.installCommand || defaultInstallForApp(app);
  let buildCommand = app.buildCommand;
  let startCommand = app.startCommand;

  if (app.packageManager === 'pip') {
    installCommand = `pip install --no-cache-dir -r ${app.directory}/requirements.txt`;
    if (startCommand.startsWith('flask')) {
      startCommand = `cd ${app.directory} && flask --app app run --host=0.0.0.0 --port=${app.port || 5000}`;
    } else if (startCommand.startsWith('uvicorn') || startCommand.startsWith('python')) {
      startCommand = `cd ${app.directory} && ${startCommand}`;
    }
  } else {
    installCommand = formatPrefixInstall(
      app.packageManager === 'unknown' ? 'npm' : app.packageManager,
      app.directory,
    );
    buildCommand =
      prefixScriptCommand(
        buildCommand,
        app.directory,
        app.packageManager === 'unknown' ? 'npm' : app.packageManager,
      ) || buildCommand;
    if (startCommand.startsWith('node ')) {
      startCommand = `node ${app.directory}/${startCommand.slice('node '.length).trim()}`;
    } else if (startCommand.startsWith('npx ')) {
      // vue-cli serve: point at nested dist
      startCommand = startCommand.replace(
        ' -s dist ',
        ` -s ${app.directory}/dist `,
      );
    } else {
      startCommand =
        prefixScriptCommand(
          startCommand,
          app.directory,
          app.packageManager === 'unknown' ? 'npm' : app.packageManager,
        ) || startCommand;
    }
  }

  return {
    framework: app.framework,
    language: app.language,
    runtime: app.runtime,
    packageManager: app.packageManager,
    packageManagerField: app.packageManagerField,
    yarnBerry: app.yarnBerry,
    installCommand,
    buildCommand,
    startCommand,
    port: app.port,
    confidence: app.confidence,
    asgiEntrypoint: app.asgiEntrypoint,
    asgiDiscoveryError: app.asgiDiscoveryError,
    applicationDirectory: app.directory,
    structure: {
      layout: 'nested-single',
      applications: [app],
    },
  };
}

function composeFrontendBackendPair(
  frontend: NestedApplication,
  backend: NestedApplication,
  all: NestedApplication[],
): ProjectAnalysis {
  // Express/Fastify + Vite/React (or Vue-on-Vite detected as react-vite)
  if (
    (backend.framework === 'express' || backend.framework === 'fastify') &&
    (frontend.framework === 'react-vite' || frontend.framework === 'vue-cli')
  ) {
    const install = [
      formatPrefixInstall(backend.packageManager, backend.directory),
      formatPrefixInstall(frontend.packageManager, frontend.directory),
    ].join(' && ');
    const build =
      prefixScriptCommand(
        frontend.buildCommand ||
          formatRunCommand(frontend.packageManager, 'build'),
        frontend.directory,
        frontend.packageManager,
      ) || formatRunCommand(frontend.packageManager, 'build');

    let start = backend.startCommand;
    if (backend.startCommand.startsWith('node ')) {
      const entry = backend.startCommand.slice('node '.length).trim();
      start = `node ${backend.directory}/${entry}`;
    } else {
      start =
        prefixScriptCommand(
          backend.startCommand,
          backend.directory,
          backend.packageManager,
        ) || backend.startCommand;
    }

    return {
      framework: 'express-vite',
      language:
        frontend.language === 'typescript' || backend.language === 'typescript'
          ? 'typescript'
          : frontend.language === 'javascript' ||
              backend.language === 'javascript'
            ? 'javascript'
            : 'unknown',
      runtime: 'node',
      packageManager: backend.packageManager !== 'unknown'
        ? backend.packageManager
        : frontend.packageManager,
      packageManagerField: backend.packageManagerField ?? frontend.packageManagerField,
      yarnBerry: backend.yarnBerry ?? frontend.yarnBerry,
      installCommand: install,
      buildCommand: build,
      startCommand: start,
      port: backend.port || 3000,
      confidence: 'high',
      frontendDirectory: frontend.directory,
      backendDirectory: backend.directory,
      structure: { layout: 'frontend-backend', applications: all },
    };
  }

  // Flask (or FastAPI) + buildable SPA → single Python container serves API + static.
  if (
    (backend.framework === 'flask' || backend.framework === 'fastapi') &&
    isBuildableFrontend(frontend)
  ) {
    if (backend.framework === 'fastapi') {
      return ambiguousAnalysis(all, [
        'Detected nested FastAPI backend + SPA frontend, but Publy does not yet',
        'auto-wire FastAPI to serve production SPA assets in one container.',
        '',
        `Frontend: ${frontend.directory}/ (${frontend.framework})`,
        `Backend: ${backend.directory}/ (fastapi)`,
        '',
        'Smallest fix: serve the built SPA from FastAPI (StaticFiles) and upload',
        'a single backend project, or add a root orchestrator that builds and starts both.',
      ].join('\n'));
    }

    const feInstall = formatPrefixInstall(
      frontend.packageManager === 'unknown' ? 'npm' : frontend.packageManager,
      frontend.directory,
    );
    const feBuild =
      prefixScriptCommand(
        frontend.buildCommand ||
          formatRunCommand(
            frontend.packageManager === 'unknown' ? 'npm' : frontend.packageManager,
            'build',
          ),
        frontend.directory,
        frontend.packageManager === 'unknown' ? 'npm' : frontend.packageManager,
      ) || `npm run build --prefix ${frontend.directory}`;

    const beInstall = `pip install --no-cache-dir -r ${backend.directory}/requirements.txt`;

    return {
      framework: 'flask-spa',
      language: 'python',
      runtime: 'python',
      packageManager: 'pip',
      installCommand: `${beInstall} && ${feInstall}`,
      buildCommand: feBuild,
      startCommand: 'python /app/publy_flask_spa.py',
      port: 5000,
      confidence: 'high',
      frontendDirectory: frontend.directory,
      backendDirectory: backend.directory,
      structure: { layout: 'frontend-backend', applications: all },
    };
  }

  return ambiguousAnalysis(all, [
    'Found conventional frontend + backend directories, but Publy could not',
    'compose a safe single-container deployment from what was detected:',
    '',
    `Frontend: ${frontend.directory}/ — ${frontend.framework} (${frontend.packageManager})`,
    `Backend: ${backend.directory}/ — ${backend.framework} (${backend.packageManager})`,
    '',
    'Supported pairs today:',
    '  - Express/Fastify + Vite/React (or Vue CLI) SPA',
    '  - Flask + buildable SPA (Vue CLI / Vite) served as static assets',
    '',
    'Smallest fix: align the stack with a supported pair, or add a root package.json',
    'with install/build/start scripts Publy can run.',
  ].join('\n'));
}

function defaultInstallForApp(app: NestedApplication): string {
  if (app.packageManager === 'pip') {
    return 'pip install --no-cache-dir -r requirements.txt';
  }
  return resolveDefaultNodeInstall(app.packageManager, false);
}

function prefixScriptCommand(
  command: string,
  directory: string,
  packageManager: PackageManager,
): string {
  if (!command?.trim()) return '';
  if (
    command.includes('--prefix') ||
    command.includes(`--dir ${directory}`) ||
    command.includes(`--cwd ${directory}`)
  ) {
    return command;
  }
  const trimmed = command.trim();
  // "npm run build" → "npm run build --prefix frontend"
  const npmRun = trimmed.match(/^npm run (\S+)(.*)$/);
  if (npmRun) {
    return `npm run ${npmRun[1]} --prefix ${directory}${npmRun[2] ?? ''}`;
  }
  const pnpmRun = trimmed.match(/^pnpm (?:run )?(\S+)(.*)$/);
  if (pnpmRun && packageManager === 'pnpm') {
    return `pnpm --dir ${directory} ${pnpmRun[1]}${pnpmRun[2] ?? ''}`;
  }
  const yarnRun = trimmed.match(/^yarn (?:run )?(\S+)(.*)$/);
  if (yarnRun && packageManager === 'yarn') {
    return `yarn --cwd ${directory} ${yarnRun[1]}${yarnRun[2] ?? ''}`;
  }
  return trimmed;
}

function formatNestedStructureLog(analysis: ProjectAnalysis): string {
  const structure = analysis.structure;
  if (!structure) return '';
  const lines = ['Detected nested application structure:'];
  for (const app of structure.applications) {
    const label =
      app.role === 'frontend'
        ? 'Frontend'
        : app.role === 'backend'
          ? 'Backend'
          : 'Application';
    lines.push('');
    lines.push(`${label}:`);
    lines.push(`- directory: ${app.directory}`);
    lines.push(`- framework: ${app.framework}`);
    lines.push(`- package manager: ${app.packageManager}`);
  }
  lines.push('');
  lines.push('Deployment strategy:');
  if (analysis.framework === 'flask-spa') {
    lines.push(
      'Single container — build SPA to static assets; Flask serves API + frontend',
    );
  } else if (analysis.framework === 'express-vite') {
    lines.push('Single container — build SPA; Node API serves the app');
  } else if (structure.layout === 'nested-single') {
    lines.push(
      `Nested single app in ${analysis.applicationDirectory}/ (${analysis.framework})`,
    );
  } else {
    lines.push(analysis.framework);
  }
  return lines.join('\n');
}

/**
 * Detect Express (or Fastify) API + Vite/React UI split across common
 * monorepo folders when the root package.json is only an orchestrator.
 */
async function detectExpressViteMonorepo(root: string): Promise<{
  clientDir: string;
  serverDir: string;
  clientRel: string;
  serverRel: string;
  hasTypescript: boolean;
} | null> {
  const clientRel = await findFirstPackageDir(root, CLIENT_PACKAGE_DIRS);
  const serverRel = await findFirstPackageDir(root, SERVER_PACKAGE_DIRS);

  if (!clientRel || !serverRel) {
    return null;
  }

  const clientDir = path.join(root, clientRel);
  const serverDir = path.join(root, serverRel);
  const clientPkg = await readPackageJson(clientDir);
  const serverPkg = await readPackageJson(serverDir);

  if (!clientPkg || !serverPkg) {
    return null;
  }

  const clientDeps = {
    ...clientPkg.dependencies,
    ...clientPkg.devDependencies,
  };
  const serverDeps = {
    ...serverPkg.dependencies,
    ...serverPkg.devDependencies,
  };

  const hasViteUi =
    hasDependency(clientDeps, 'vite') ||
    (hasDependency(clientDeps, 'react') &&
      (await pathExists(path.join(clientDir, 'vite.config.ts')) ||
        (await pathExists(path.join(clientDir, 'vite.config.js'))) ||
        (await pathExists(path.join(clientDir, 'vite.config.mjs')))));

  const hasNodeApi =
    hasDependency(serverDeps, 'express') || hasDependency(serverDeps, 'fastify');

  if (!hasViteUi || !hasNodeApi) {
    return null;
  }

  const hasTypescript =
    (await pathExists(path.join(clientDir, 'tsconfig.json'))) ||
    (await pathExists(path.join(serverDir, 'tsconfig.json')));

  return { clientDir, serverDir, clientRel, serverRel, hasTypescript };
}

async function findFirstPackageDir(
  root: string,
  candidates: readonly string[],
): Promise<string | null> {
  for (const name of candidates) {
    if (await pathExists(path.join(root, name, 'package.json'))) {
      return name;
    }
  }
  return null;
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

async function detectNodePackageManager(
  root: string,
  extraDirs: string[] = [],
): Promise<PackageManager> {
  const searchRoots = [root, ...extraDirs];

  for (const dir of searchRoots) {
    if (await pathExists(path.join(dir, 'pnpm-lock.yaml'))) {
      return 'pnpm';
    }
  }

  for (const dir of searchRoots) {
    if (await pathExists(path.join(dir, 'yarn.lock'))) {
      return 'yarn';
    }
  }

  for (const dir of searchRoots) {
    if (
      (await pathExists(path.join(dir, 'bun.lockb'))) ||
      (await pathExists(path.join(dir, 'bun.lock')))
    ) {
      return 'bun';
    }
  }

  for (const dir of searchRoots) {
    if (await pathExists(path.join(dir, 'package-lock.json'))) {
      return 'npm';
    }
  }

  // Default when package.json exists but no lockfile — npm is the safest baseline.
  return 'npm';
}

function resolveNodeInstallCommand(
  framework: ProjectFramework,
  packageManager: PackageManager,
  packageJson: PackageJson,
  monorepo: { clientRel: string; serverRel: string } | null,
  hasLockfile: boolean,
): string {
  const scripts = packageJson.scripts ?? {};
  for (const name of ['install:all', 'install:packages', 'bootstrap', 'setup']) {
    if (scripts[name]) {
      return formatRunCommand(packageManager, name);
    }
  }

  if (framework === 'express-vite' && monorepo) {
    return [
      formatPrefixInstall(packageManager, monorepo.serverRel),
      formatPrefixInstall(packageManager, monorepo.clientRel),
    ].join(' && ');
  }

  return resolveDefaultNodeInstall(packageManager, hasLockfile);
}

function resolveDefaultNodeInstall(
  packageManager: PackageManager,
  hasLockfile: boolean,
): string {
  switch (packageManager) {
    case 'pnpm':
      return hasLockfile ? 'pnpm install --frozen-lockfile' : 'pnpm install';
    case 'yarn':
      return hasLockfile ? 'yarn install --frozen-lockfile' : 'yarn install';
    case 'bun':
      return hasLockfile ? 'bun install --frozen-lockfile' : 'bun install';
    case 'npm':
      return hasLockfile ? 'npm ci' : 'npm install';
    default:
      return 'npm install';
  }
}

async function hasNodeLockfile(
  root: string,
  extraDirs: string[],
  packageManager: PackageManager,
): Promise<boolean> {
  const searchRoots = [root, ...extraDirs];
  for (const dir of searchRoots) {
    switch (packageManager) {
      case 'pnpm':
        if (await pathExists(path.join(dir, 'pnpm-lock.yaml'))) return true;
        break;
      case 'yarn':
        if (await pathExists(path.join(dir, 'yarn.lock'))) return true;
        break;
      case 'bun':
        if (
          (await pathExists(path.join(dir, 'bun.lockb'))) ||
          (await pathExists(path.join(dir, 'bun.lock')))
        ) {
          return true;
        }
        break;
      case 'npm':
      default:
        if (await pathExists(path.join(dir, 'package-lock.json'))) return true;
        break;
    }
  }
  return false;
}

async function detectYarnBerry(root: string): Promise<boolean> {
  const contents = await readTextFile(root, 'yarn.lock');
  return contents ? isYarnBerryLockfile(contents) : false;
}

function formatPrefixInstall(packageManager: PackageManager, dir: string): string {
  switch (packageManager) {
    case 'pnpm':
      return `pnpm install --dir ${dir}`;
    case 'yarn':
      return `yarn --cwd ${dir} install`;
    case 'bun':
      return `bun install --cwd ${dir}`;
    case 'npm':
    default:
      return `npm install --prefix ${dir}`;
  }
}

function resolveNodeBuildCommand(
  framework: ProjectFramework,
  packageManager: PackageManager,
  packageJson: PackageJson,
): string {
  switch (framework) {
    case 'nextjs':
    case 'react-vite':
    case 'vue-cli':
    case 'express-vite':
    case 'nestjs':
      return formatRunCommand(packageManager, 'build');
    case 'express':
    case 'fastify':
      // Optional build (e.g. TypeScript compile) when the project defines one.
      return packageJson.scripts?.build
        ? formatRunCommand(packageManager, 'build')
        : '';
    default:
      // Unknown / generic Node: honor package.json build when present.
      return packageJson.scripts?.build
        ? formatRunCommand(packageManager, 'build')
        : '';
  }
}

async function resolveNodeStartCommand(
  framework: ProjectFramework,
  packageJson: PackageJson,
  packageManager: PackageManager,
  root: string,
): Promise<{ startCommand: string; inferred: boolean }> {
  // Vite preview defaults to :4173 and localhost-only. Docker publishes the
  // analyzer port (5173) and needs 0.0.0.0 — pass flags through the PM script.
  if (framework === 'react-vite') {
    const port = resolvePort('react-vite');
    return {
      startCommand: `${formatRunCommand(packageManager, 'preview')} -- --host 0.0.0.0 --port ${port}`,
      inferred: true,
    };
  }

  if (framework === 'vue-cli') {
    const port = resolvePort('vue-cli');
    // Vue CLI has no preview — serve production dist (npx at runtime).
    return {
      startCommand: `npx --yes serve -s dist -l tcp://0.0.0.0:${port}`,
      inferred: true,
    };
  }

  if (packageJson.scripts?.start) {
    return {
      startCommand: formatRunCommand(packageManager, 'start'),
      inferred: false,
    };
  }

  switch (framework) {
    case 'nextjs':
      return { startCommand: 'next start', inferred: true };
    case 'nestjs':
      return { startCommand: 'node dist/main.js', inferred: true };
    case 'express-vite':
      return {
        startCommand: formatRunCommand(packageManager, 'start'),
        inferred: true,
      };
    case 'express':
    case 'fastify': {
      const entry = await inferNodeEntry(root, packageJson);
      return {
        startCommand: entry ? `node ${entry}` : 'node server.js',
        inferred: true,
      };
    }
    default: {
      // Generic Node: main entry, then preview (static frontend), else empty.
      const entry = await inferRunnableJsEntry(root, packageJson);
      if (entry) {
        return { startCommand: `node ${entry}`, inferred: true };
      }
      if (packageJson.scripts?.preview) {
        const port = resolvePort('unknown');
        return {
          startCommand: `${formatRunCommand(packageManager, 'preview')} -- --host 0.0.0.0 --port ${port}`,
          inferred: true,
        };
      }
      return { startCommand: '', inferred: true };
    }
  }
}

function resolvePythonStartCommand(
  framework: ProjectFramework,
): { startCommand: string; inferred: boolean } {
  switch (framework) {
    case 'fastapi':
      // FastAPI start commands come from discoverFastapiAsgiEntrypoint().
      return { startCommand: '', inferred: true };
    case 'flask':
      return {
        startCommand: 'flask --app app run --host=0.0.0.0 --port=5000',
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
    case 'vue-cli':
      return 3000;
    case 'express':
    case 'express-vite':
    case 'nestjs':
    case 'fastify':
      return 3000;
    case 'fastapi':
      return 8000;
    case 'flask':
    case 'flask-spa':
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

/**
 * Generic Node start must be plain `node <file>`. Skip .ts entries unless a
 * compiled .js sibling exists — analysis must not assume tsx/ts-node.
 */
async function inferRunnableJsEntry(
  root: string,
  packageJson: PackageJson,
): Promise<string | null> {
  const raw = await inferNodeEntry(root, packageJson);
  if (!raw) return null;

  if (raw.endsWith('.ts') || raw.endsWith('.tsx') || raw.endsWith('.mts')) {
    const jsSibling = raw.replace(/\.tsx?$|\.mts$/i, '.js');
    if (await pathExists(path.join(root, jsSibling))) {
      return jsSibling;
    }
    return null;
  }

  if (await pathExists(path.join(root, raw))) {
    return raw;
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
