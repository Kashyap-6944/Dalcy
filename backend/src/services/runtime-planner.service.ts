/**
 * Runtime planner service.
 *
 * Responsibility: convert analyzer facts into a concrete deployment plan
 * (base image, install/build/start commands, ports, health check). Does not
 * generate Dockerfiles, build images, run containers, or execute user code.
 *
 * Planning is capability-based:
 *   recognized framework → optimized strategy
 *   unknown + runnable package.json scripts/entry → generic Node/static plan
 *   truly unsupported → null + a precise failure explanation
 *
 * Framework detection improves the plan; it is not the only path to a plan.
 */
import type {
  AnalysisConfidence,
  PackageManager,
  ProjectAnalysis,
  ProjectFramework,
  ProjectRuntime,
} from './project-analyzer.service';
import { deploymentLog } from './deployment-log.service';
import {
  COREPACK_PROMPT_ENV,
  formatVersionSourceLabel,
  isProvisionError,
  isYarnBerryVersion,
  resolveNodePackageManagerProvision,
  type NodePackageManagerProvision,
  type PackageManagerProvisioning,
  type PackageManagerVersionSource,
} from './node-package-manager.service';

/** Subset of analyzer metadata accepted by the planner. */
export type RuntimePlanInput = Pick<
  ProjectAnalysis,
  | 'framework'
  | 'runtime'
  | 'packageManager'
  | 'packageManagerField'
  | 'yarnBerry'
  | 'language'
  | 'installCommand'
  | 'buildCommand'
  | 'startCommand'
  | 'port'
  | 'asgiEntrypoint'
  | 'asgiDiscoveryError'
  | 'structure'
  | 'applicationDirectory'
  | 'frontendDirectory'
  | 'backendDirectory'
  | 'discoveryError'
> & {
  confidence?: AnalysisConfidence;
};

/** Deployment decisions derived from project metadata. */
export type RuntimePlan = {
  runtime: ProjectRuntime;
  baseImage: string;
  workingDirectory: string;
  installCommand: string;
  buildCommand: string;
  startCommand: string;
  exposedPort: number;
  outputDirectory: string;
  healthCheck: string;
  environment: Record<string, string>;
  confidence: AnalysisConfidence;
  packageManager: PackageManager;
  packageManagerVersion: string | null;
  packageManagerVersionSource: PackageManagerVersionSource;
  packageManagerProvisioning: PackageManagerProvisioning;
  provisionCommands: string[];
  /** Handlebars template under templates/docker/ (default from runtime). */
  dockerfileTemplate?: string;
  /** Multi-stage SPA frontend build (flask-spa). */
  spaFrontend?: {
    directory: string;
    packageManager: PackageManager;
    installCommand: string;
    buildCommand: string;
    outputDirectory: string;
    /** Rewrite hardcoded localhost API base URLs inside the image only. */
    rewriteLocalApiBaseUrl: boolean;
  };
  backendDirectory?: string;
};

/**
 * Framework-specific planning strategy. New frameworks register here without
 * changing the planner's public API.
 */
type FrameworkPlanStrategy = {
  runtime: ProjectRuntime;
  baseImage: string;
  outputDirectory: string;
  healthCheck: string;
  /** When true, drop the analyzer build command (e.g. Express). */
  skipBuild?: boolean;
  environment?: Record<string, string>;
};

/**
 * Converts project metadata into a runtime deployment plan.
 *
 * Future runtimes (Bun, Deno, Rust, Go, Java) plug in as new strategies
 * keyed by framework or runtime — keep `plan()` as the single entrypoint.
 */
export class RuntimePlannerService {
  /**
   * Produces a deployment plan from analyzer metadata.
   * Returns `null` when Publy cannot safely infer how to run the project.
   */
  plan(
    metadata: RuntimePlanInput,
    deploymentId?: string,
  ): RuntimePlan | null {
    if (deploymentId) {
      deploymentLog.write({
        deploymentId,
        source: 'PLANNER',
        level: 'INFO',
        message: `Planning runtime for ${metadata.framework}.`,
      });
      if (metadata.structure && metadata.structure.layout !== 'root') {
        deploymentLog.write({
          deploymentId,
          source: 'PLANNER',
          level: 'INFO',
          message: formatPlannerStructureLog(metadata),
        });
      }
      if (metadata.framework === 'fastapi') {
        deploymentLog.write({
          deploymentId,
          source: 'PLANNER',
          level: 'INFO',
          message: [
            `Detected framework: FastAPI`,
            `Detected Python package manager: ${metadata.packageManager}`,
            `Detected ASGI entrypoint: ${metadata.asgiEntrypoint ?? '(none)'}`,
            `Detected port: ${metadata.port}`,
            `Runtime: python:3.12-slim`,
          ].join('\n'),
        });
      }
    }

    if (metadata.discoveryError?.trim()) {
      writePlannerWarning(deploymentId, metadata.discoveryError.trim());
      return null;
    }

    if (
      metadata.framework === 'fastapi' &&
      (!metadata.startCommand?.trim() || metadata.asgiDiscoveryError)
    ) {
      const explanation =
        metadata.asgiDiscoveryError?.trim() ||
        describeFastapiEntrypointFailure(metadata);
      writePlannerWarning(deploymentId, explanation);
      return null;
    }

    const provision = resolveNodePackageManagerProvision({
      packageManager: metadata.packageManager,
      packageManagerField: metadata.packageManagerField,
      yarnBerry: metadata.yarnBerry,
    });

    if (isProvisionError(provision)) {
      writePlannerWarning(deploymentId, provision.error);
      return null;
    }

    const strategy = FRAMEWORK_STRATEGIES[metadata.framework];
    let result: RuntimePlan | null = null;

    if (metadata.framework === 'flask-spa') {
      result = buildFlaskSpaPlan(metadata, provision);
    } else if (strategy) {
      result = buildPlanFromStrategy(metadata, strategy, provision);
    } else if (canPlanGenericNode(metadata)) {
      result = buildGenericNodePlan(metadata, provision);
      if (deploymentId) {
        deploymentLog.write({
          deploymentId,
          source: 'PLANNER',
          level: 'INFO',
          message:
            'Framework unknown — using generic Node plan from package.json capabilities.',
        });
      }
    }

    if (!result) {
      const explanation = describePlanFailure(metadata);
      writePlannerWarning(deploymentId, explanation);
      return null;
    }

    if (!result.startCommand?.trim()) {
      const explanation =
        metadata.framework === 'fastapi'
          ? describeFastapiEntrypointFailure(metadata)
          : describePlanFailure(metadata);
      writePlannerWarning(deploymentId, explanation);
      return null;
    }

    if (deploymentId) {
      logPackageManagerPlan(deploymentId, result);
      if (metadata.framework === 'fastapi' && metadata.asgiEntrypoint) {
        deploymentLog.write({
          deploymentId,
          source: 'PLANNER',
          level: 'INFO',
          message: `Generating FastAPI runtime using ${metadata.asgiEntrypoint}`,
        });
      }
      if (metadata.framework === 'flask-spa') {
        deploymentLog.write({
          deploymentId,
          source: 'PLANNER',
          level: 'INFO',
          message: [
            'Deployment strategy:',
            'Build frontend production assets, then run Flask serving API + static SPA',
            `Frontend: ${metadata.frontendDirectory}`,
            `Backend: ${metadata.backendDirectory}`,
            'Public port: 5000 (single container)',
          ].join('\n'),
        });
      }
      deploymentLog.write({
        deploymentId,
        source: 'PLANNER',
        level: 'SUCCESS',
        message: `Runtime planned with ${result.baseImage} on port ${result.exposedPort}.`,
      });
    }

    return result;
  }

  /** Human-readable explanation when `plan()` returns null. */
  describeFailure(metadata: RuntimePlanInput): string {
    const provision = resolveNodePackageManagerProvision({
      packageManager: metadata.packageManager,
      packageManagerField: metadata.packageManagerField,
      yarnBerry: metadata.yarnBerry,
    });
    if (isProvisionError(provision)) {
      return provision.error;
    }
    return describePlanFailure(metadata);
  }
}

/** Shared singleton for the upload pipeline and future Docker generation. */
export const runtimePlanner = new RuntimePlannerService();

/**
 * Per-framework deployment defaults.
 * Add Bun/Deno/Rust/Go/Java by extending this map (and install command helpers).
 */
const FRAMEWORK_STRATEGIES: Partial<Record<ProjectFramework, FrameworkPlanStrategy>> = {
  nextjs: {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: '.next',
    healthCheck: '/',
  },
  'react-vite': {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: 'dist',
    healthCheck: '/',
  },
  'vue-cli': {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: 'dist',
    healthCheck: '/',
  },
  /**
   * Express/Fastify API that serves a Vite-built React UI from a monorepo
   * (client/ + server/). Install/build/start come from the root orchestrator.
   */
  'express-vite': {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: 'client/dist',
    healthCheck: '/health',
  },
  express: {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: '',
    healthCheck: '/',
    skipBuild: true,
  },
  nestjs: {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: 'dist',
    healthCheck: '/',
  },
  fastify: {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    outputDirectory: '',
    healthCheck: '/',
    skipBuild: true,
  },
  fastapi: {
    runtime: 'python',
    baseImage: 'python:3.12-slim',
    outputDirectory: '',
    healthCheck: '/health',
    skipBuild: true,
  },
  flask: {
    runtime: 'python',
    baseImage: 'python:3.12-slim',
    outputDirectory: '',
    healthCheck: '/',
    skipBuild: true,
  },
};

function resolveWorkingDirectory(_metadata: RuntimePlanInput): string {
  // Keep /app so `COPY . .` maps the archive root correctly. Nested apps use
  // prefixed install/build/start commands (or flask-spa multi-stage paths).
  return '/app';
}

function buildFlaskSpaPlan(
  metadata: RuntimePlanInput,
  _provision: NodePackageManagerProvision,
): RuntimePlan | null {
  const frontendDir = metadata.frontendDirectory?.trim();
  const backendDir = metadata.backendDirectory?.trim();
  if (!frontendDir || !backendDir) {
    return null;
  }

  const frontendApp = metadata.structure?.applications.find(
    (app) => app.directory === frontendDir,
  );
  const fePm =
    frontendApp?.packageManager && frontendApp.packageManager !== 'unknown'
      ? frontendApp.packageManager
      : 'npm';

  // Prefer install over ci so missing lockfiles still build.
  const feInstall =
    fePm === 'pnpm'
      ? 'pnpm install'
      : fePm === 'yarn'
        ? 'yarn install'
        : 'npm install';

  // Build runs inside the frontend stage WORKDIR — no --prefix.
  const feBuild =
    fePm === 'pnpm'
      ? 'pnpm build'
      : fePm === 'yarn'
        ? 'yarn build'
        : 'npm run build';

  const port = metadata.port > 0 ? metadata.port : 5000;

  return {
    runtime: 'python',
    baseImage: 'python:3.12-slim',
    workingDirectory: '/app',
    installCommand: `pip install --no-cache-dir -r ${backendDir}/requirements.txt`,
    buildCommand: '',
    startCommand: 'python /app/publy_flask_spa.py',
    exposedPort: port,
    outputDirectory: `${backendDir}/static`,
    healthCheck: '/',
    environment: {
      PORT: String(port),
      // Redis/Celery optional — Hospital Management falls back without REDIS_URL.
    },
    confidence: metadata.confidence ?? 'high',
    dockerfileTemplate: 'python-spa.hbs',
    spaFrontend: {
      directory: frontendDir,
      packageManager: fePm,
      installCommand: feInstall,
      buildCommand: feBuild,
      outputDirectory: 'dist',
      rewriteLocalApiBaseUrl: true,
    },
    backendDirectory: backendDir,
    packageManager: 'pip',
    packageManagerVersion: null,
    packageManagerVersionSource: 'none',
    packageManagerProvisioning: 'none',
    provisionCommands: [],
  };
}

function buildPlanFromStrategy(
  metadata: RuntimePlanInput,
  strategy: FrameworkPlanStrategy,
  provision: NodePackageManagerProvision,
): RuntimePlan {
  const installCommand = refineInstallCommand(
    metadata.installCommand?.trim() ||
      resolveInstallCommand(metadata.packageManager, metadata.framework),
    provision,
  );
  const buildCommand = strategy.skipBuild ? '' : metadata.buildCommand;
  const confidence = metadata.confidence ?? 'medium';

  const environment: Record<string, string> = {
    PORT: String(metadata.port),
    ...strategy.environment,
    ...corepackEnvironment(provision),
  };

  if (strategy.runtime === 'node') {
    environment.NODE_ENV = 'production';
  }

  return {
    runtime: strategy.runtime,
    baseImage: strategy.baseImage,
    workingDirectory: resolveWorkingDirectory(metadata),
    installCommand,
    buildCommand,
    startCommand: metadata.startCommand,
    exposedPort: metadata.port,
    outputDirectory: strategy.outputDirectory,
    healthCheck: strategy.healthCheck,
    environment,
    confidence,
    ...packageManagerPlanFields(provision),
  };
}

/** Unknown framework is still runnable when we have a start command. */
function canPlanGenericNode(metadata: RuntimePlanInput): boolean {
  if (metadata.runtime !== 'node' && metadata.runtime !== 'unknown') {
    return false;
  }
  if (
    metadata.packageManager === 'unknown' ||
    metadata.packageManager === 'pip'
  ) {
    return false;
  }
  return Boolean(metadata.startCommand?.trim());
}

function buildGenericNodePlan(
  metadata: RuntimePlanInput,
  provision: NodePackageManagerProvision,
): RuntimePlan {
  const installCommand = refineInstallCommand(
    metadata.installCommand?.trim() ||
      resolveInstallCommand(metadata.packageManager, 'unknown'),
    provision,
  );
  const startCommand = metadata.startCommand.trim();
  const isPreview = /\bpreview\b/.test(startCommand);
  const port = metadata.port > 0 ? metadata.port : 3000;

  const environment: Record<string, string> = {
    PORT: String(port),
    NODE_ENV: 'production',
    ...corepackEnvironment(provision),
  };

  return {
    runtime: 'node',
    baseImage: 'node:22-alpine',
    workingDirectory: resolveWorkingDirectory(metadata),
    installCommand,
    buildCommand: metadata.buildCommand?.trim() ?? '',
    startCommand,
    exposedPort: port,
    outputDirectory: isPreview ? 'dist' : '',
    healthCheck: '/',
    environment,
    confidence: metadata.confidence ?? 'low',
    ...packageManagerPlanFields(provision),
  };
}

/**
 * Precise unsupported explanation for logs and API errors.
 * Prefer this over a bare "unknown framework".
 */
export function describePlanFailure(metadata: RuntimePlanInput): string {
  if (metadata.discoveryError?.trim()) {
    return metadata.discoveryError.trim();
  }

  if (metadata.framework === 'fastapi') {
    return describeFastapiEntrypointFailure(metadata);
  }

  const lines: string[] = [
    "Publy couldn't determine how to run this project.",
    '',
    'Detected:',
    `  Language: ${metadata.language}`,
    `  Package manager: ${metadata.packageManager}`,
    `  Framework: ${metadata.framework}`,
    `  Runtime: ${metadata.runtime}`,
  ];

  if (metadata.structure?.applications?.length) {
    lines.push('');
    lines.push('Application candidates:');
    for (const app of metadata.structure.applications) {
      lines.push(
        `  - ${app.directory}/ — ${app.framework} (${app.language}, ${app.packageManager})`,
      );
    }
  }

  lines.push(
    '',
    'Publy looked for:',
    '  - a recognized framework (Next.js, React/Vite, Vue CLI, Express, NestJS, Fastify, FastAPI, Flask)',
    '  - conventional nested apps in frontend/, backend/, client/, server/, api/, app/',
    '  - package.json scripts.start or a runnable main entry (for generic Node)',
    '  - package.json scripts.preview (for generic static/Vite preview)',
    '  - requirements.txt / pyproject.toml with a supported Python framework',
    '',
  );

  const missing: string[] = [];
  if (!metadata.startCommand?.trim()) {
    missing.push(
      'no usable start command (add "scripts.start", or a "main" pointing at a .js file)',
    );
  }
  if (
    metadata.runtime === 'unknown' &&
    metadata.packageManager === 'unknown'
  ) {
    missing.push('no package.json or Python requirements manifest');
  }
  if (metadata.runtime === 'python' && metadata.framework === 'unknown') {
    missing.push(
      'Python project without FastAPI/Flask markers in requirements.txt',
    );
  }

  if (missing.length > 0) {
    lines.push('Missing:');
    for (const item of missing) {
      lines.push(`  - ${item}`);
    }
    lines.push('');
  }

  lines.push(
    'Smallest fix: add a package.json "start" script Publy can run in Docker,',
  );
  lines.push('for example: "start": "node server.js"');
  lines.push(
    'Or place the app under a conventional folder (frontend/, backend/, app/).',
  );

  return lines.join('\n');
}

function formatPlannerStructureLog(metadata: RuntimePlanInput): string {
  const apps = metadata.structure?.applications ?? [];
  const lines = ['Detected nested application structure:'];
  for (const app of apps) {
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
  if (metadata.framework === 'flask-spa') {
    lines.push(
      'Single container — build SPA to static assets; Flask serves API + frontend',
    );
  } else if (metadata.framework === 'express-vite') {
    lines.push('Single container — build SPA; Node API serves the app');
  } else if (metadata.structure?.layout === 'nested-single') {
    lines.push(
      `Nested single app in ${metadata.applicationDirectory}/ (${metadata.framework})`,
    );
  } else {
    lines.push(String(metadata.framework));
  }
  return lines.join('\n');
}

function describeFastapiEntrypointFailure(metadata: RuntimePlanInput): string {
  if (metadata.asgiDiscoveryError?.trim()) {
    return metadata.asgiDiscoveryError.trim();
  }

  return [
    'Publy detected FastAPI but could not identify an ASGI application to start.',
    '',
    'Detected:',
    `  Language: ${metadata.language}`,
    `  Package manager: ${metadata.packageManager}`,
    '  Framework: fastapi',
    '',
    'Publy looked for FastAPI() assignments in:',
    '  - main.py / app.py / server.py / api.py / application.py',
    '  - under src/, app/, api/, backend/',
    '',
    'Set publy.json "asgi" to the uvicorn target when the entrypoint is non-standard,',
    'for example: { "asgi": "app.main:app" }',
  ].join('\n');
}

function writePlannerWarning(
  deploymentId: string | undefined,
  message: string,
): void {
  if (deploymentId) {
    deploymentLog.write({
      deploymentId,
      source: 'PLANNER',
      level: 'WARNING',
      message,
    });
  }
}

function packageManagerPlanFields(provision: NodePackageManagerProvision) {
  return {
    packageManager: provision.packageManager,
    packageManagerVersion: provision.packageManagerVersion,
    packageManagerVersionSource: provision.packageManagerVersionSource,
    packageManagerProvisioning: provision.packageManagerProvisioning,
    provisionCommands: provision.provisionCommands,
  };
}

function corepackEnvironment(
  provision: NodePackageManagerProvision,
): Record<string, string> {
  if (provision.packageManagerProvisioning !== 'corepack') {
    return {};
  }
  return { ...COREPACK_PROMPT_ENV };
}

function refineInstallCommand(
  installCommand: string,
  provision: NodePackageManagerProvision,
): string {
  if (
    provision.packageManager === 'yarn' &&
    isYarnBerryVersion(provision.packageManagerVersion) &&
    installCommand.includes('yarn install --frozen-lockfile')
  ) {
    return installCommand.replace(
      'yarn install --frozen-lockfile',
      'yarn install --immutable',
    );
  }
  return installCommand;
}

function logPackageManagerPlan(
  deploymentId: string | undefined,
  plan: RuntimePlan,
): void {
  if (!deploymentId) return;
  if (plan.runtime !== 'node') return;
  if (
    plan.packageManager === 'unknown' ||
    plan.packageManager === 'pip'
  ) {
    return;
  }

  const lines = [`Detected package manager: ${plan.packageManager}`];

  if (plan.packageManager === 'npm') {
    lines.push('Using npm bundled with the Node image');
  } else if (plan.packageManagerVersion) {
    const label =
      plan.packageManager === 'pnpm'
        ? 'Detected pnpm version'
        : `Detected ${plan.packageManager} version`;
    lines.push(
      `${label}: ${plan.packageManagerVersion} (${formatVersionSourceLabel(plan.packageManagerVersionSource)})`,
    );
    lines.push(
      `Provisioning ${plan.packageManager} for build environment via ${plan.packageManagerProvisioning}`,
    );
  }

  if (plan.installCommand.trim()) {
    lines.push(`Installing dependencies with ${plan.packageManager}`);
  }
  if (plan.buildCommand.trim()) {
    lines.push('Building application');
  }

  deploymentLog.write({
    deploymentId,
    source: 'PLANNER',
    level: 'INFO',
    message: lines.join('\n'),
  });
}

function resolveInstallCommand(
  packageManager: PackageManager,
  framework: ProjectFramework,
): string {
  if (framework === 'fastapi' || framework === 'flask' || packageManager === 'pip') {
    return 'pip install --no-cache-dir -r requirements.txt';
  }

  switch (packageManager) {
    case 'pnpm':
      return 'pnpm install --frozen-lockfile';
    case 'yarn':
      return 'yarn install --frozen-lockfile';
    case 'bun':
      return 'bun install --frozen-lockfile';
    case 'npm':
      return 'npm ci';
    default:
      return 'npm install';
  }
}
