import type { Command } from 'commander';
import { createInterface } from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';
import { getApiErrorMessage, publyApi } from '../services/api.js';
import { getConfig } from '../services/config.js';
import { writeCredentials } from '../services/credentials.js';
import { printError, printSuccess } from '../utils/logger.js';

export function registerLoginCommand(program: Command): void {
  program
    .command('login')
    .description('Log in to Publy and store a session token for CLI commands')
    .option('--email <email>', 'Account email')
    .option('--password <password>', 'Account password')
    .action(async (options: { email?: string; password?: string }) => {
      try {
        const email = options.email ?? (await prompt('Email: '));
        const password = options.password ?? (await prompt('Password: ', true));
        const result = await publyApi.login(email, password);
        writeCredentials({
          apiUrl: getConfig().apiUrl,
          email: result.user.email,
          token: result.token,
        });
        printSuccess(`Logged in as ${result.user.email}`);
      } catch (error) {
        printError(getApiErrorMessage(error));
        process.exitCode = 1;
      }
    });
}

async function prompt(label: string, silent = false): Promise<string> {
  const rl = createInterface({ input, output });
  if (silent && typeof output.write === 'function') {
    const original = output.write.bind(output);
    output.write = ((chunk: string | Uint8Array, ...args: unknown[]) => {
      if (typeof chunk === 'string' && chunk !== label && !chunk.includes('\n')) {
        return true;
      }
      return original(chunk, ...(args as []));
    }) as typeof output.write;
    const value = await rl.question(label);
    output.write = original;
    rl.close();
    return value.trim();
  }
  const value = await rl.question(label);
  rl.close();
  return value.trim();
}
