/**
 * Dockerfile generator service.
 *
 * Responsibility: render a RuntimePlan into a Dockerfile via Handlebars
 * templates under templates/docker/. Writes only to generated/{deploymentId}/
 * — never mutates the uploaded project tree, builds images, or runs Docker.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import Handlebars from 'handlebars';
import { env } from '../config/env';
import { deploymentLog } from './deployment-log.service';
import {
  nodeCommandsNeedProvisionedBinary,
} from './node-package-manager.service';
import type { RuntimePlan } from './runtime-planner.service';

/** Absolute roots resolved from this file so tests work regardless of cwd. */
const TEMPLATES_DIR = path.resolve(__dirname, '../../templates', 'docker');

/** Maps planner runtime identifiers to Handlebars template filenames. */
const RUNTIME_TEMPLATES: Record<string, string> = {
  node: 'node.hbs',
  python: 'python.hbs',
};

export type GenerateDockerfileResult = {
  /** Absolute path to the written Dockerfile. */
  dockerfilePath: string;
  /** Rendered Dockerfile contents. */
  contents: string;
  /** deploymentId used for the generated/ folder. */
  deploymentId: string;
};

/**
 * Domain error for Dockerfile generation failures.
 */
export class DockerfileGeneratorError extends Error {
  readonly statusCode: number;

  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DockerfileGeneratorError';
    this.statusCode = statusCode;
  }
}

/**
 * Renders RuntimePlan → Dockerfile using Handlebars templates.
 *
 * Extension point: drop `templates/docker/<runtime>.hbs` and register it in
 * `RUNTIME_TEMPLATES` — no string-concatenation changes required.
 */
export class DockerfileGeneratorService {
  /**
   * Generates `generated/{deploymentId}/Dockerfile` from the given plan.
   */
  async generate(plan: RuntimePlan, deploymentId: string): Promise<GenerateDockerfileResult> {
    const safeDeploymentId = assertSafeDeploymentId(deploymentId);
    const templateName =
      plan.dockerfileTemplate?.trim() || RUNTIME_TEMPLATES[plan.runtime];
    deploymentLog.write({
      deploymentId: safeDeploymentId,
      source: 'DOCKER',
      level: 'INFO',
      message: `Generating Dockerfile for ${plan.runtime}.`,
    });

    if (!templateName) {
      throw new DockerfileGeneratorError(
        `Unsupported runtime "${plan.runtime}". No Dockerfile template is registered.`,
        400,
      );
    }

    if (!plan.startCommand?.trim()) {
      throw new DockerfileGeneratorError(
        'Runtime plan is missing a startCommand; cannot generate CMD.',
        400,
      );
    }

    const contents = await this.renderContents(plan);

    const outputDir = path.join(env.generatedDir, safeDeploymentId);
    const dockerfilePath = path.join(outputDir, 'Dockerfile');

    await fs.mkdir(outputDir, { recursive: true });
    await fs.writeFile(dockerfilePath, contents, 'utf8');

    deploymentLog.write({
      deploymentId: safeDeploymentId,
      source: 'DOCKER',
      level: 'SUCCESS',
      message: `Dockerfile generated with ${templateName}.`,
    });

    return {
      dockerfilePath,
      contents,
      deploymentId: safeDeploymentId,
    };
  }

  /** Render Dockerfile text without writing to disk (tests + generate). */
  async renderContents(plan: RuntimePlan): Promise<string> {
    if (!plan.startCommand?.trim()) {
      throw new DockerfileGeneratorError(
        'Runtime plan is missing a startCommand; cannot generate CMD.',
        400,
      );
    }

    assertPackageManagerProvisioned(plan);

    const templateName =
      plan.dockerfileTemplate?.trim() ||
      RUNTIME_TEMPLATES[plan.runtime];
    if (!templateName) {
      throw new DockerfileGeneratorError(
        `Unsupported runtime "${plan.runtime}". No Dockerfile template is registered.`,
        400,
      );
    }

    const templatePath = path.join(TEMPLATES_DIR, templateName);
    const templateSource = await fs.readFile(templatePath, 'utf8');
    const template = Handlebars.compile(templateSource, { noEscape: false });
    const cmdParts = splitCommand(plan.startCommand);
    const provisionCommands = plan.provisionCommands ?? [];

    return (
      template({
        baseImage: plan.baseImage,
        workingDirectory: plan.workingDirectory,
        installCommand: plan.installCommand,
        buildCommand: plan.buildCommand?.trim() ? plan.buildCommand.trim() : '',
        startCommand: plan.startCommand,
        exposedPort: plan.exposedPort,
        provisionCommands,
        usesCorepack: plan.packageManagerProvisioning === 'corepack',
        cmdJson: JSON.stringify(cmdParts),
        spaFrontend: plan.spaFrontend,
        backendDirectory: plan.backendDirectory,
      }).trimEnd() + '\n'
    );
  }
}

/** Shared singleton for future upload/deploy pipeline wiring. */
export const dockerfileGenerator = new DockerfileGeneratorService();

function assertPackageManagerProvisioned(plan: RuntimePlan): void {
  const needed = nodeCommandsNeedProvisionedBinary([
    plan.installCommand,
    plan.buildCommand,
    plan.startCommand,
  ]);
  if (!needed) return;

  const commands = plan.provisionCommands ?? [];
  if (commands.length > 0) return;

  throw new DockerfileGeneratorError(
    [
      `Publy detected ${needed} but the runtime plan does not provision it.`,
      '',
      `Stage: dockerfile`,
      `Package manager: ${needed}`,
      `Requested version: ${plan.packageManagerVersion ?? '(none)'}`,
      `Provisioning: ${plan.packageManagerProvisioning ?? '(none)'}`,
      '',
      `Refusing to generate a Dockerfile that would fail with "${needed}: not found".`,
    ].join('\n'),
    400,
  );
}

/**
 * Splits a start command into argv tokens for Docker exec-form CMD.
 * Shell features (cd, &&, env assignments) are wrapped in `sh -c`.
 */
function splitCommand(command: string): string[] {
  const trimmed = command.trim();
  if (!trimmed) {
    throw new DockerfileGeneratorError('Start command is empty after parsing.');
  }

  if (
    /\s&&\s/.test(trimmed) ||
    /(^|[;&|])\s*cd\s/.test(trimmed) ||
    /^[A-Za-z_][\w]*=/.test(trimmed)
  ) {
    return ['sh', '-c', trimmed];
  }

  const parts = trimmed.split(/\s+/).filter((part) => part.length > 0);

  if (parts.length === 0) {
    throw new DockerfileGeneratorError('Start command is empty after parsing.');
  }

  return parts;
}

/**
 * Prevents path traversal via deploymentId when writing under generated/.
 */
function assertSafeDeploymentId(deploymentId: string): string {
  const trimmed = deploymentId.trim();

  if (!trimmed) {
    throw new DockerfileGeneratorError('deploymentId is required.');
  }

  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new DockerfileGeneratorError('deploymentId contains invalid path characters.');
  }

  // UUIDs and similar opaque ids are expected; keep the check permissive but safe.
  if (!/^[A-Za-z0-9._-]+$/.test(trimmed)) {
    throw new DockerfileGeneratorError('deploymentId contains invalid characters.');
  }

  return trimmed;
}
