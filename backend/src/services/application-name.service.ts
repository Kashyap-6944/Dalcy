/**
 * Application name service.
 *
 * Owns the naming rules shared by every naming source (CLI override,
 * publy.json, generated fallback) and resolves the final applicationName for
 * a deployment. Deployment behavior is untouched; this only adds metadata.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { deploymentLog } from './deployment-log.service';

export const APPLICATION_NAME_MIN_LENGTH = 3;
export const APPLICATION_NAME_MAX_LENGTH = 50;

/** Lowercase letters, digits, and single hyphens between segments. */
const APPLICATION_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ApplicationNameSource = 'request' | 'publy.json' | 'generated';

export type ResolvedApplicationName = {
  name: string;
  source: ApplicationNameSource;
};

/** Structured validation failure that maps to an HTTP 400 response. */
export class ApplicationNameValidationError extends Error {
  readonly statusCode = 400;
  readonly code = 'INVALID_APPLICATION_NAME';
  readonly details: string[];

  constructor(details: string[]) {
    super('Invalid application name.');
    this.name = 'ApplicationNameValidationError';
    this.details = details;
  }
}

/** Returns every rule the candidate name violates (empty when valid). */
export function validateApplicationName(name: string): string[] {
  const violations: string[] = [];

  if (name.length < APPLICATION_NAME_MIN_LENGTH) {
    violations.push(
      `Name must be at least ${APPLICATION_NAME_MIN_LENGTH} characters long.`,
    );
  }

  if (name.length > APPLICATION_NAME_MAX_LENGTH) {
    violations.push(
      `Name must be at most ${APPLICATION_NAME_MAX_LENGTH} characters long.`,
    );
  }

  if (!APPLICATION_NAME_PATTERN.test(name)) {
    violations.push(
      'Name may only contain lowercase letters, numbers, and hyphens, and must start and end with a letter or number.',
    );
  }

  return violations;
}

export function assertValidApplicationName(name: string): void {
  const violations = validateApplicationName(name);

  if (violations.length > 0) {
    throw new ApplicationNameValidationError(violations);
  }
}

export type ResolveApplicationNameInput = {
  deploymentId: string;
  /** Explicit name from the upload request (CLI flag wins client-side). */
  requestedName?: string;
  /** Extracted project root; used to read publy.json. */
  projectPath: string;
};

/**
 * Resolution order: request override → publy.json → generated fallback.
 * Explicit names are validated strictly; only the fallback is synthesized.
 */
export async function resolveApplicationName(
  input: ResolveApplicationNameInput,
): Promise<ResolvedApplicationName> {
  const { deploymentId, requestedName, projectPath } = input;

  if (requestedName) {
    assertValidApplicationName(requestedName);
    return { name: requestedName, source: 'request' };
  }

  const configuredName = await readPublyConfigName(deploymentId, projectPath);

  if (configuredName) {
    assertValidApplicationName(configuredName);
    return { name: configuredName, source: 'publy.json' };
  }

  return {
    name: `app-${deploymentId.replaceAll('-', '').slice(0, 8)}`,
    source: 'generated',
  };
}

/**
 * Reads "name" from publy.json in the project root. Unknown properties are
 * ignored; a malformed file is logged and skipped rather than failing the
 * deployment, because only invalid names are rejected at this milestone.
 */
async function readPublyConfigName(
  deploymentId: string,
  projectPath: string,
): Promise<string | undefined> {
  const configPath = path.join(projectPath, 'publy.json');
  let raw: string;

  try {
    raw = await fs.readFile(configPath, 'utf8');
  } catch {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(raw);

    if (
      parsed &&
      typeof parsed === 'object' &&
      'name' in parsed &&
      typeof (parsed as { name: unknown }).name === 'string'
    ) {
      return (parsed as { name: string }).name;
    }
  } catch {
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'WARNING',
      message: 'publy.json is not valid JSON; ignoring project configuration.',
    });
  }

  return undefined;
}
