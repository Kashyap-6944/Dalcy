#!/usr/bin/env node

/**
 * Publy CLI entrypoint.
 *
 * Registers commands only; command behavior lives in commands/ and all REST,
 * archive, polling, and terminal concerns remain in their dedicated modules.
 */
import { Command } from 'commander';
import { registerSignupCommand } from './commands/auth.js';
import { registerDeleteCommand } from './commands/delete.js';
import { registerDeploymentsCommand } from './commands/deployments.js';
import { registerLoginCommand } from './commands/login.js';
import { registerLogoutCommand } from './commands/logout.js';
import { registerPublishCommand } from './commands/publish.js';
import { registerRestartCommand } from './commands/restart.js';
import { registerStatusCommand } from './commands/status.js';
import { registerStopCommand } from './commands/stop.js';
import { registerWhoamiCommand } from './commands/whoami.js';

const program = new Command();

program
  .name('publy')
  .description('Publish and manage projects on Publy')
  .version('0.1.0')
  .showHelpAfterError();

registerSignupCommand(program);
registerLoginCommand(program);
registerLogoutCommand(program);
registerWhoamiCommand(program);
registerPublishCommand(program);
registerStatusCommand(program);
registerDeploymentsCommand(program);
registerStopCommand(program);
registerRestartCommand(program);
registerDeleteCommand(program);

await program.parseAsync(process.argv);
