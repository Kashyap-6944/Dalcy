import process from 'node:process';
import type { Command } from 'commander';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { getConfig } from '../services/config.js';
import { writeCredentials } from '../services/credentials.js';
import { printError, printSuccess } from '../utils/logger.js';

export function registerSignupCommand(program: Command): void {
  program
    .command('signup')
    .description('Create a Publy account and store a CLI session')
    .requiredOption('--name <name>', 'Your name')
    .requiredOption('--email <email>', 'Account email')
    .requiredOption('--password <password>', 'Account password')
    .action(async (options: { name: string; email: string; password: string }) => {
      try {
        const result = await publyApi.signUp(options);
        writeCredentials({
          apiUrl: getConfig().apiUrl,
          token: result.token,
          email: result.user.email,
        });
        printSuccess(`Signed up as ${result.user.email}`);
      } catch (error) {
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}
