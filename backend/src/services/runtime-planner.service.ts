/**
 * Runtime planner service.
 *
 * Responsibility: convert analyzer facts into a concrete deployment plan
 * (base image, install/build/start commands, ports, health check). Does not
 * generate Dockerfiles, build images, run containers, or execute user code.
 *
 * Analyzer = facts. Planner = decisions. Docker generation will consume this
 * plan in a later milestone.
 */
import type {
  AnalysisConfidence,
  PackageManager,
  ProjectAnalysis,
  ProjectFramework,
  ProjectRuntime,
} from './project-analyzer.service';

/** Subset of analyzer metadata accepted by the planner. */
export type RuntimePlanInput = Pick<
  ProjectAnalysis,
  | 'framework'
  | 'runtime'
  | 'packageManager'
  | 'language'
  | 'buildCommand'
  | 'startCommand'
  | 'port'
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
   * Returns `null` when the framework is unknown / unsupported.
   */
  plan(metadata: RuntimePlanInput): RuntimePlan | null {
    if (metadata.framework === 'unknown') {
      console.log('Runtime plan: unknown framework → null');
      return null;
    }

    const strategy = FRAMEWORK_STRATEGIES[metadata.framework];

    if (!strategy) {
      console.log(`Runtime plan: no strategy for framework "${metadata.framework}" → null`);
      return null;
    }

    const installCommand = resolveInstallCommand(metadata.packageManager, metadata.framework);
    const buildCommand = strategy.skipBuild ? '' : metadata.buildCommand;
    const startCommand = metadata.startCommand;
    const confidence = metadata.confidence ?? 'medium';

    const environment: Record<string, string> = {
      PORT: String(metadata.port),
      ...strategy.environment,
    };

    if (strategy.runtime === 'node') {
      environment.NODE_ENV = 'production';
    }

    const result: RuntimePlan = {
      runtime: strategy.runtime,
      baseImage: strategy.baseImage,
      workingDirectory: '/app',
      installCommand,
      buildCommand,
      startCommand,
      exposedPort: metadata.port,
      outputDirectory: strategy.outputDirectory,
      healthCheck: strategy.healthCheck,
      environment,
      confidence,
    };

    console.log(
      `Runtime plan: framework=${metadata.framework} image=${result.baseImage} port=${result.exposedPort}`,
    );

    return result;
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
    healthCheck: '/',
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
