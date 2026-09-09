import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { clearCredentials } from '../services/credentials.js';
import { printError, printSuccess } from '../utils/logger.js';

export function registerLogoutCommand(program: Command): void {
  program
    .command('logout')
    .description('Revoke the stored Publy CLI session')
    .action(async () => {
      try {
        await publyApi.logout();
      } catch (error) {
        printError(getApiErrorMessage(error));
      }
      clearCredentials();
      printSuccess('Logged out');
    });
}
