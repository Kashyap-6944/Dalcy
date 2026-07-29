/**
 * Deployment orchestrator service.
 *
 * Responsibility: single entry point for the deploy pipeline. Coordinates
 * independent stage services in order; never embeds analyzer/builder/runner
 * logic itself. Services remain unaware of this orchestrator.
 *
 * Future stages (health check, nginx, SSL, rollback, registry push, cleanup)
 * plug into `PIPELINE_STAGES` without changing existing stage services.
 */
import path from 'node:path';
import { containerRunner } from './container-runner.service';
import { dockerBuilder } from './docker-builder.service';
import { dockerfileGenerator } from './dockerfile-generator.service';
import { projectAnalyzer, type ProjectAnalysis } from './project-analyzer.service';
import { runtimePlanner, type RuntimePlan } from './runtime-planner.service';
import { getDeployment } from './upload.service';

/** Ordered pipeline stage identifiers — extend here as Publy grows. */
export type DeploymentStage =
  | 'analyze'
  | 'runtime-plan'
  | 'dockerfile'
  | 'docker-build'
  | 'container-run';

export type DeploymentImageInfo = {
  imageName: string;
  imageId: string;
  buildDurationMs: number;
};

export type DeploymentContainerInfo = {
  containerId: string;
  containerName: string;
  hostPort: number;
  containerPort: number;
  /** Alias of hostPort for older clients. */
  port: number;
};

export type DeploymentSuccess = {
  success: true;
  deploymentId: string;
  analysis: ProjectAnalysis;
  runtimePlan: RuntimePlan;
  image: DeploymentImageInfo;
  container: DeploymentContainerInfo;
  duration: number;
};

export type DeploymentFailure = {
  success: false;
  deploymentId: string;
  failedStage: DeploymentStage | 'lookup';
  error: string;
  logs: string[];
  duration: number;
};

export type DeploymentResult = DeploymentSuccess | DeploymentFailure;

/**
 * Coordinates analyze → plan → Dockerfile → build → run.
 */
export class DeploymentOrchestratorService {
  /**
   * Runs the full deployment pipeline for an uploaded project.
   */
  async deploy(deploymentId: string): Promise<DeploymentResult> {
    const startedAt = Date.now();
    const logs: string[] = [];
    const id = deploymentId.trim();
    let currentStage: DeploymentStage | 'lookup' = 'lookup';

    const log = (message: string) => {
      const line = `[Deployment ${id}] ${message}`;
      console.log(line);
      logs.push(line);
    };

    try {
      if (!id) {
        return fail(id, 'lookup', 'deploymentId is required.', logs, startedAt);
      }

      const deployment = getDeployment(id);

      if (!deployment) {
        return fail(
          id,
          'lookup',
          `Deployment "${id}" not found. Upload a project first.`,
          logs,
          startedAt,
        );
      }

      // --- 1. Analyze -------------------------------------------------------
      currentStage = 'analyze';
      log('Starting Analysis');
      let analysis: ProjectAnalysis;

      try {
        analysis = await projectAnalyzer.analyze(deployment.projectPath);
      } catch (error) {
        return fail(id, 'analyze', toErrorMessage(error), logs, startedAt);
      }

      // --- 2. Runtime plan --------------------------------------------------
      currentStage = 'runtime-plan';
      log('Planning Runtime');
      const runtimePlan = runtimePlanner.plan(analysis);

      if (!runtimePlan) {
        return fail(
          id,
          'runtime-plan',
          'Unable to produce a runtime plan for this project (unsupported/unknown framework).',
          logs,
          startedAt,
        );
      }

      // --- 3. Dockerfile ----------------------------------------------------
      currentStage = 'dockerfile';
      log('Generating Dockerfile');
      let dockerfilePath: string;

      try {
        const generated = await dockerfileGenerator.generate(runtimePlan, id);
        dockerfilePath = generated.dockerfilePath;
      } catch (error) {
        return fail(id, 'dockerfile', toErrorMessage(error), logs, startedAt);
      }

      // --- 4. Image build ---------------------------------------------------
      currentStage = 'docker-build';
      log('Building Image');
      const buildResult = await dockerBuilder.build({
        deploymentId: id,
        projectPath: deployment.projectPath,
        dockerfilePath:
          dockerfilePath ||
          path.resolve(process.cwd(), 'generated', id, 'Dockerfile'),
      });

      if (!buildResult.success) {
        logs.push(...buildResult.logs);
        return fail(id, 'docker-build', buildResult.error, logs, startedAt);
      }

      logs.push(...buildResult.logs);

      const image: DeploymentImageInfo = {
        imageName: buildResult.imageName,
        imageId: buildResult.imageId,
        buildDurationMs: buildResult.buildDurationMs,
      };

      // --- 5. Container run -------------------------------------------------
      currentStage = 'container-run';
      log('Running Container');
      const runResult = await containerRunner.run({
        deploymentId: id,
        imageName: image.imageName,
        plan: runtimePlan,
      });

      if (!runResult.success) {
        logs.push(...runResult.logs);
        return fail(id, 'container-run', runResult.error, logs, startedAt);
      }

      logs.push(...runResult.logs);

      log('Deployment Complete');

      return {
        success: true,
        deploymentId: id,
        analysis,
        runtimePlan,
        image,
        container: {
          containerId: runResult.containerId,
          containerName: runResult.containerName,
          hostPort: runResult.hostPort,
          containerPort: runResult.containerPort,
          port: runResult.hostPort,
        },
        duration: Date.now() - startedAt,
      };
    } catch (error) {
      // Last-resort catch — never throw to Express.
      return fail(id, currentStage, toErrorMessage(error), logs, startedAt);
    }
  }
}

/** Shared singleton used by the deploy HTTP controller. */
export const deploymentOrchestrator = new DeploymentOrchestratorService();

function fail(
  deploymentId: string,
  failedStage: DeploymentStage | 'lookup',
  error: string,
  logs: string[],
  startedAt: number,
): DeploymentFailure {
  console.error(`[Deployment ${deploymentId}] Failed at ${failedStage}: ${error}`);

  return {
    success: false,
    deploymentId,
    failedStage,
    error,
    logs,
    duration: Date.now() - startedAt,
  };
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected deployment failure.';
}
