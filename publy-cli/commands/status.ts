/**
 * `publy status <id>` command.
 *
 * Displays the complete registry record for one deployment.
 */
import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { buildPublicAppUrl } from '../services/config.js';
import {
  formatDate,
  formatFramework,
  printDetails,
  printError,
} from '../utils/logger.js';

export function registerStatusCommand(program: Command): void {
  program
    .command('status <deploymentId>')
    .description('Show detailed deployment status')
    .action(async (deploymentId: string) => {
      try {
        const deployment = await publyApi.getDeployment(deploymentId);

        const slug = deployment.applicationName;
        printDetails([
          ['Application', slug ?? '—'],
          ['Deployment ID', deployment.deploymentId],
          ['Status', deployment.status],
          ['Framework', formatFramework(deployment.framework)],
          ['Runtime', deployment.runtime],
          ['Public URL', deployment.publicUrl ?? (slug ? buildPublicAppUrl(slug) : '—')],
          ['Image', deployment.imageName],
          ['Image ID', deployment.imageId],
          ['Container', deployment.containerName],
          ['Container ID', deployment.containerId],
          ['Started', formatDate(deployment.startedAt)],
          ['Completed', formatDate(deployment.completedAt)],
          ['Updated', formatDate(deployment.updatedAt)],
        ]);
      } catch (error) {
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
