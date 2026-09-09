import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { printError, printSuccess } from '../utils/logger.js';

export function registerWhoamiCommand(program: Command): void {
  program
    .command('whoami')
    .description('Show the authenticated Publy user')
    .action(async () => {
      try {
        const user = await publyApi.me();
        printSuccess(`${user.name} <${user.email}>`);
      } catch (error) {
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
