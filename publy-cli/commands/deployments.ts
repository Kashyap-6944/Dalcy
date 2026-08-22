/**
 * `publy deployments` command.
 *
 * Renders all deployment registry records in a dependency-free fixed table.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import {
  formatDate,
  formatFramework,
  printError,
  printTable,
} from '../utils/logger.js';

export function registerDeploymentsCommand(program: Command): void {
  program
    .command('deployments')
    .description('List all deployments')
    .action(async () => {
      try {
        const deployments = await publyApi.listDeployments();

        if (deployments.length === 0) {
          console.log('No deployments found.');
          return;
        }

        printTable(
          ['Application', 'Deployment ID', 'Status', 'Framework', 'Port', 'Started'],
          deployments.map((deployment) => [
            deployment.applicationName ?? '—',
            deployment.deploymentId,
            deployment.status,
            formatFramework(deployment.framework),
            deployment.hostPort?.toString() ?? '—',
            formatDate(deployment.startedAt),
          ]),
        );
      } catch (error) {
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
