/**
 * `publy stop <id>` command.
 *
 * Stops the deployment container through the backend management API.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { printError, printSuccess } from '../utils/logger.js';
import { startSpinner } from '../utils/spinner.js';

export function registerStopCommand(program: Command): void {
  program
    .command('stop <deploymentId>')
    .description('Stop a running deployment')
    .action(async (deploymentId: string) => {
      const spinner = startSpinner('Stopping deployment');

      try {
        await publyApi.stopDeployment(deploymentId);
        spinner.succeed('Deployment stopped');
        printSuccess(deploymentId);
      } catch (error) {
        spinner.fail('Failed to stop deployment');
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
