/**
 * `publy restart <id>` command.
 *
 * Requests a restart and polls the registry until the deployment is RUNNING.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { pollUntilRunning } from '../services/poller.js';
import { printDetails, printError } from '../utils/logger.js';
import { startSpinner } from '../utils/spinner.js';

export function registerRestartCommand(program: Command): void {
  program
    .command('restart <deploymentId>')
    .description('Restart a stopped or running deployment')
    .action(async (deploymentId: string) => {
      const spinner = startSpinner('Restarting deployment');
      const abortController = new AbortController();

      try {
        const polling = pollUntilRunning(
          deploymentId,
          (status) => {
            spinner.text = `Restarting deployment (${status})`;
          },
          abortController.signal,
        );
        const deployment = await Promise.race([
          polling,
          publyApi.restartDeployment(deploymentId),
        ]);

        abortController.abort();
        spinner.succeed('Deployment restarted');
        printDetails([
          ['Deployment ID', deployment.deploymentId],
          ['URL', deployment.url],
          ['Host Port', deployment.hostPort],
          ['Status', deployment.status],
        ]);
      } catch (error) {
        abortController.abort();
        spinner.fail('Failed to restart deployment');
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
