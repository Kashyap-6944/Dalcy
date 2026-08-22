/**
 * `publy delete <id>` command.
 *
 * Removes the deployment container and registry record through the backend.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { printError, printSuccess } from '../utils/logger.js';
import { startSpinner } from '../utils/spinner.js';

export function registerDeleteCommand(program: Command): void {
  program
    .command('delete <deploymentId>')
    .description('Delete a deployment')
    .action(async (deploymentId: string) => {
      const spinner = startSpinner('Deleting deployment');

      try {
        await publyApi.deleteDeployment(deploymentId);
        spinner.succeed('Deployment deleted');
        printSuccess(deploymentId);
      } catch (error) {
        spinner.fail('Failed to delete deployment');
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
