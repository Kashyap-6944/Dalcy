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
import { env } from '../config/env';
import { classifyDeploymentFailure } from '../deployments/failure-model';
import type { PublicDeploymentFailure } from '../deployments/failure-model';
import { cleanupDeploymentArtifacts } from './artifact-cleanup.service';
import { buildQueue } from './build-queue.service';
import { containerRunner } from './container-runner.service';
import { deploymentActivity } from './deployment-activity.service';
import { deploymentLog } from './deployment-log.service';
import { prepareDeploymentBuildContext } from './docker-context.service';
import { dockerBuilder } from './docker-builder.service';
import { dockerfileGenerator } from './dockerfile-generator.service';
import { deploymentRegistry } from './deployment-registry.service';
import { projectAnalyzer, type ProjectAnalysis } from './project-analyzer.service';
import { projectRegistry } from './project-registry.service';
import { resolveRuntimeHttpOrigin } from './runtime-target';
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
  startedAt: string;
  status: 'running';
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
  failure: PublicDeploymentFailure;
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
    let buildSlotHeld = false;

    const log = (message: string) => {
      const line = `[Deployment ${id}] ${message}`;
      logs.push(line);
      if (id) {
        deploymentLog.write({
          deploymentId: id,
          source: 'SYSTEM',
          level: 'INFO',
          message,
        });
      }
    };

    try {
      if (!id) {
        return await fail(id, 'lookup', 'deploymentId is required.', logs, startedAt);
      }

      const deployment = getDeployment(id);

      if (!deployment) {
        return await fail(
          id,
          'lookup',
          `Deployment "${id}" not found. Upload a project first.`,
          logs,
          startedAt,
        );
      }

      if (!deploymentRegistry.get(id)) {
        await deploymentRegistry.create({ deploymentId: id, status: 'UPLOADED' });
      }

      // --- 1. Analyze -------------------------------------------------------
      currentStage = 'analyze';
      log('Starting Analysis');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'PROJECT_ANALYSIS_STARTED',
        level: 'INFO',
        message: 'Project analysis started',
      });
      let analysis: ProjectAnalysis;

      try {
        analysis = await projectAnalyzer.analyze(deployment.projectPath, id);
      } catch (error) {
        return await fail(id, 'analyze', toErrorMessage(error), logs, startedAt);
      }

      await deploymentRegistry.update(id, {
        status: 'ANALYZED',
        framework: analysis.framework,
        runtime: analysis.runtime,
      });
      deploymentActivity.record({
        deploymentId: id,
        stage: 'PROJECT_ANALYZED',
        level: 'SUCCESS',
        message: `${formatFramework(analysis.framework)} detected`,
        metadata: {
          framework: analysis.framework,
          runtime: analysis.runtime,
          packageManager: analysis.packageManager,
        },
      });

      // --- 2. Runtime plan --------------------------------------------------
      currentStage = 'runtime-plan';
      log('Planning Runtime');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'RUNTIME_PLANNING_STARTED',
        level: 'INFO',
        message: 'Runtime planning started',
      });
      const runtimePlan = runtimePlanner.plan(analysis, id);

      if (!runtimePlan) {
        return await fail(
          id,
          'runtime-plan',
          runtimePlanner.describeFailure(analysis),
          logs,
          startedAt,
        );
      }

      await deploymentRegistry.update(id, {
        status: 'PLANNED',
        runtimeSnapshot: {
          baseImage: runtimePlan.baseImage,
          installCommand: runtimePlan.installCommand,
          buildCommand: runtimePlan.buildCommand,
          startCommand: runtimePlan.startCommand,
          exposedPort: runtimePlan.exposedPort,
          healthCheck: runtimePlan.healthCheck,
          packageManager: runtimePlan.packageManager,
          packageManagerVersion: runtimePlan.packageManagerVersion,
          packageManagerProvisioning: runtimePlan.packageManagerProvisioning,
          memoryLimit: env.runtimeMemoryLimit,
          cpuLimit: env.runtimeCpuLimit,
          environment: {
            ...runtimePlan.environment,
            ...deployment.environment,
          },
        },
      });
      deploymentActivity.record({
        deploymentId: id,
        stage: 'RUNTIME_PLANNED',
        level: 'SUCCESS',
        message: 'Runtime planned',
        metadata: {
          baseImage: runtimePlan.baseImage,
          containerPort: runtimePlan.exposedPort,
          packageManager: runtimePlan.packageManager,
          packageManagerVersion: runtimePlan.packageManagerVersion,
          packageManagerProvisioning: runtimePlan.packageManagerProvisioning,
        },
      });

      // --- 3. Dockerfile ----------------------------------------------------
      currentStage = 'dockerfile';
      log('Generating Dockerfile');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'DOCKERFILE_GENERATION_STARTED',
        level: 'INFO',
        message: 'Dockerfile generation started',
      });
      let dockerfilePath: string;

      try {
        const generated = await dockerfileGenerator.generate(runtimePlan, id);
        dockerfilePath = generated.dockerfilePath;
      } catch (error) {
        return await fail(id, 'dockerfile', toErrorMessage(error), logs, startedAt);
      }
      deploymentActivity.record({
        deploymentId: id,
        stage: 'DOCKERFILE_GENERATED',
        level: 'SUCCESS',
        message: 'Dockerfile generated',
      });

      // --- 4. Image build ---------------------------------------------------
      currentStage = 'docker-build';
      const queued = buildQueue.isSaturated();
      if (queued) {
        log('Waiting for available build capacity');
        deploymentActivity.record({
          deploymentId: id,
          stage: 'BUILD_QUEUED',
          level: 'INFO',
          message: 'Queued. Waiting for available build capacity.',
        });
      }
      await buildQueue.acquire();
      buildSlotHeld = true;
      log('Building Image');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'DOCKER_BUILD_STARTED',
        level: 'INFO',
        message: 'Docker image build started',
      });
      await deploymentRegistry.update(id, {
        status: 'BUILDING',
      });
      try {
        await prepareDeploymentBuildContext({
          deploymentId: id,
          projectPath: deployment.projectPath,
          runtimePlan,
          priorSanitization: deployment.contextSanitization,
        });
      } catch (error) {
        return await fail(
          id,
          'docker-build',
          toErrorMessage(error),
          logs,
          startedAt,
        );
      }
      const buildResult = await dockerBuilder.build({
        deploymentId: id,
        projectPath: deployment.projectPath,
        dockerfilePath:
          dockerfilePath ||
          path.resolve(process.cwd(), 'generated', id, 'Dockerfile'),
        packageManager: runtimePlan.packageManager,
        packageManagerVersion: runtimePlan.packageManagerVersion,
        packageManagerProvisioning: runtimePlan.packageManagerProvisioning,
        provisionCommands: runtimePlan.provisionCommands,
        timeoutMs: env.buildTimeoutSeconds * 1000,
      });

      if (!buildResult.success) {
        logs.push(...buildResult.logs);
        return await fail(id, 'docker-build', buildResult.error, logs, startedAt);
      }

      logs.push(...buildResult.logs);

      const image: DeploymentImageInfo = {
        imageName: buildResult.imageName,
        imageId: buildResult.imageId,
        buildDurationMs: buildResult.buildDurationMs,
      };
      deploymentActivity.record({
        deploymentId: id,
        stage: 'DOCKER_BUILD_COMPLETED',
        level: 'SUCCESS',
        message: 'Docker image built',
        metadata: {
          imageName: image.imageName,
          imageId: image.imageId,
          durationMs: image.buildDurationMs,
        },
      });

      await deploymentRegistry.update(id, {
        imageName: image.imageName,
        imageId: image.imageId,
      });

      // --- 5. Container run -------------------------------------------------
      currentStage = 'container-run';
      log('Running Container');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'CONTAINER_STARTING',
        level: 'INFO',
        message: 'Container starting',
      });
      const registryRecord = deploymentRegistry.get(id);
      const runResult = await containerRunner.run({
        deploymentId: id,
        imageName: image.imageName,
        plan: runtimePlan,
        environment: deployment.environment,
        applicationName: registryRecord?.applicationName ?? null,
        projectId: registryRecord?.projectId ?? null,
        deploymentNumber: registryRecord?.deploymentNumber ?? null,
      });

      if (!runResult.success) {
        logs.push(...runResult.logs);
        return await fail(id, 'container-run', runResult.error, logs, startedAt);
      }

      logs.push(...runResult.logs);
      deploymentActivity.record({
        deploymentId: id,
        stage: 'CONTAINER_RUNNING',
        level: 'SUCCESS',
        message: 'Container started',
        metadata: {
          containerId: runResult.containerId,
          containerName: runResult.containerName,
          hostPort: runResult.hostPort,
        },
      });

      await deploymentRegistry.update(id, {
        status: 'RUNNING',
        containerId: runResult.containerId,
        containerName: runResult.containerName,
        hostPort: runResult.hostPort,
        url: resolveRuntimeHttpOrigin({
          containerName: runResult.containerName,
          hostPort: runResult.hostPort,
          containerPort: runResult.containerPort,
        }),
        startedAt: runResult.startedAt,
        completedAt: new Date().toISOString(),
      });

      // Permanent share stays on the project — point it at this success.
      // Failed deploys never call this, so the previous live version remains.
      const projectId = registryRecord?.projectId;
      if (projectId) {
        await projectRegistry.setLatestSuccessfulDeployment(projectId, id);
      }

      const shareProject = projectId ? projectRegistry.get(projectId) : undefined;

      log('Deployment Complete');
      deploymentActivity.record({
        deploymentId: id,
        stage: 'DEPLOYMENT_COMPLETED',
        level: 'SUCCESS',
        message: 'Deployment completed',
        metadata: {
          durationMs: Date.now() - startedAt,
          url: shareProject?.publicUrl ?? null,
          shareUrl: shareProject?.shareUrl ?? null,
          shareSlug: shareProject?.shareSlug ?? null,
        },
      });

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
          startedAt: runResult.startedAt,
          status: runResult.status,
          port: runResult.hostPort,
        },
        duration: Date.now() - startedAt,
      };
    } catch (error) {
      // Last-resort catch — never throw to Express.
      return await fail(id, currentStage, toErrorMessage(error), logs, startedAt);
    } finally {
      if (buildSlotHeld) {
        buildQueue.release();
      }
    }
  }
}

/** Shared singleton used by the deploy HTTP controller. */
export const deploymentOrchestrator = new DeploymentOrchestratorService();

async function fail(
  deploymentId: string,
  failedStage: DeploymentStage | 'lookup',
  error: string,
  logs: string[],
  startedAt: number,
): Promise<DeploymentFailure> {
  const failure = classifyDeploymentFailure({ failedStage, error });

  if (deploymentRegistry.get(deploymentId)) {
    await deploymentRegistry.update(deploymentId, {
      status: 'FAILED',
      completedAt: new Date().toISOString(),
    });
  }

  if (deploymentId) {
    deploymentLog.write({
      deploymentId,
      source: 'SYSTEM',
      level: 'ERROR',
      message: `Deployment failed at ${failedStage}: ${error}`,
    });
    deploymentActivity.record({
      deploymentId,
      stage: 'FAILED',
      level: 'ERROR',
      message: failure.explanation,
      metadata: {
        failedStage,
        code: failure.code,
        hint: failure.hint,
        title: failure.title,
        technical: error,
      },
    });
    const removeImage =
      failedStage === 'docker-build' || failedStage === 'container-run';
    await cleanupDeploymentArtifacts({
      deploymentId,
      removeImage,
      removeContainer: failedStage === 'container-run',
      removeWorkspace: false,
    });
  }

  return {
    success: false,
    deploymentId,
    failedStage,
    error: failure.explanation,
    failure,
    logs,
    duration: Date.now() - startedAt,
  };
}

function toErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unexpected deployment failure.';
}

function formatFramework(framework: string): string {
  switch (framework) {
    case 'nextjs':
      return 'Next.js';
    case 'react-vite':
      return 'React (Vite)';
    case 'express-vite':
      return 'Express + Vite';
    case 'flask-spa':
      return 'Flask + SPA';
    case 'vue-cli':
      return 'Vue CLI';
    default:
      return framework.charAt(0).toUpperCase() + framework.slice(1);
  }
}
