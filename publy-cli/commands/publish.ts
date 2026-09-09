/**
 * `publy publish` command.
 *
 * Archives the current directory, uploads it, starts the deployment pipeline,
 * polls registry state, and prints the resulting local deployment metadata.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { readStoredToken } from '../services/credentials.js';
import {
  ApplicationNameError,
  resolveApplicationName,
} from '../services/application-name.js';
import { buildPublicAppUrl } from '../services/config.js';
import { pollUntilRunning } from '../services/poller.js';
import { createProjectArchive, formatArchiveSize } from '../services/zip.js';
import {
  formatDuration,
  formatFramework,
  printDetails,
  printError,
  printSuccess,
} from '../utils/logger.js';
import {
  DeploymentSpinner,
  startSpinner,
} from '../utils/spinner.js';

export function registerPublishCommand(program: Command): void {
  program
    .command('publish')
    .description('Publish the project in the current directory')
    .option(
      '--name <name>',
      'Application name (lowercase letters, numbers, hyphens; 3-50 chars)',
    )
    .action(async (options: { name?: string }) => {
      if (!readStoredToken()) {
        printError('Not logged in. Run `publy login` first.');
        process.exitCode = 1;
        return;
      }

      const commandStartedAt = Date.now();
      const projectDirectory = process.cwd();
      let applicationName;

      try {
        applicationName = await resolveApplicationName({
          flagName: options.name,
          projectDirectory,
        });
      } catch (error) {
        printError(
          error instanceof ApplicationNameError
            ? error.message
            : getApiErrorMessage(error),
        );
        process.exitCode = 1;
        return;
      }

      console.log(
        `Publishing as "${applicationName.name}" (from ${applicationName.source})`,
      );

      const compressSpinner = startSpinner('Packaging project...');
      let archive: Awaited<
        ReturnType<typeof createProjectArchive>
      > | undefined;

      try {
        archive = await createProjectArchive(projectDirectory);
        compressSpinner.succeed('Packaging project...');
        console.log(
          `Excluded ${archive.excludedFileCount.toLocaleString('en-US')} files`,
        );
        console.log(`Archive: ${formatArchiveSize(archive.sizeBytes)}`);

        const uploadSpinner = startSpinner('Uploading project');
        let uploaded;

        try {
          uploaded = await publyApi.uploadProject(
            archive.zipPath,
            applicationName.name,
          );
          uploadSpinner.succeed('Uploaded project');
        } catch (error) {
          uploadSpinner.fail('Upload failed');
          throw error;
        }

        const deploymentSpinner = new DeploymentSpinner();
        const abortController = new AbortController();
        const logTailer = tailDockerBuildLogs(
          uploaded.deploymentId,
          deploymentSpinner,
          abortController.signal,
        );

        try {
          const polling = pollUntilRunning(
            uploaded.deploymentId,
            (status, deployment) =>
              deploymentSpinner.update(status, { queued: deployment.queued }),
            abortController.signal,
          );
          const deploymentRequest = publyApi
            .startDeployment(uploaded.deploymentId)
            .then(() => publyApi.getDeployment(uploaded.deploymentId));
          const deployment = await Promise.race([
            polling,
            deploymentRequest,
          ]);

          abortController.abort();
          await logTailer;
          deploymentSpinner.update('RUNNING');
          deploymentSpinner.succeed();
          printSuccess('Application published.');

          const slug =
            deployment.applicationName ?? applicationName.name;
          const publicUrl =
            deployment.publicUrl ?? (slug ? buildPublicAppUrl(slug) : '');

          printDetails([
            ['Public URL', publicUrl],
            ['Application', slug],
            [
              'Deployment',
              deployment.deploymentNumber
                ? `#${deployment.deploymentNumber}`
                : '—',
            ],
            ['Deployment ID', deployment.deploymentId],
            ['Framework', formatFramework(deployment.framework)],
            ['Time', formatDuration(Date.now() - commandStartedAt)],
          ]);
        } catch (error) {
          abortController.abort();
          await logTailer;
          deploymentSpinner.fail(
            error instanceof Error ? error.message.split('\n')[0] : 'Publish failed',
          );
          throw error;
        }
      } catch (error) {
        if (compressSpinner.isSpinning) {
          compressSpinner.fail('Packaging failed');
        }
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      } finally {
        await archive?.cleanup();
      }
    });
}

const BUILD_STAGE_INDEX = 2;
const BUILD_DETAIL_MAX_LENGTH = 60;

/**
 * Streams the newest docker build output line into the "Building Docker
 * image" spinner so long builds show live progress. Best effort only —
 * log fetch errors never affect the publish itself.
 */
async function tailDockerBuildLogs(
  deploymentId: string,
  spinner: DeploymentSpinner,
  signal: AbortSignal,
): Promise<void> {
  let lastMessage = '';

  while (!signal.aborted) {
    if (spinner.stageIndex === BUILD_STAGE_INDEX) {
      try {
        const logs = await publyApi.getDeploymentLogs(deploymentId);
        const latestBuildLine = logs
          .filter((entry) => entry.source === 'DOCKER')
          .at(-1);

        if (latestBuildLine && latestBuildLine.message !== lastMessage) {
          lastMessage = latestBuildLine.message;
          spinner.setDetail(truncateDetail(latestBuildLine.message));
        }
      } catch {
        // Ignore: streaming detail is cosmetic.
      }
    }

    await sleep(1_000);
  }
}

function truncateDetail(message: string): string {
  const singleLine = message.replace(/\s+/g, ' ').trim();

  return singleLine.length > BUILD_DETAIL_MAX_LENGTH
    ? `${singleLine.slice(0, BUILD_DETAIL_MAX_LENGTH - 1)}…`
    : singleLine;
}

function sleep(milliseconds: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

