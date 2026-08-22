/**
 * Application name resolution for `publy publish`.
 *
 * Priority: --name flag → publy.json "name" → sanitized folder name →
 * generated fallback. Explicit names are validated strictly; derived names
 * are sanitized instead of rejected.
 */
import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';

export const APPLICATION_NAME_MIN_LENGTH = 3;
export const APPLICATION_NAME_MAX_LENGTH = 50;

const APPLICATION_NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export type ApplicationNameSource =
  | 'flag'
  | 'publy.json'
  | 'directory'
  | 'generated';

export type ResolvedApplicationName = {
  name: string;
  source: ApplicationNameSource;
};

export class ApplicationNameError extends Error {
  readonly details: string[];

  constructor(source: string, details: string[]) {
    super(
      `Invalid application name from ${source}:\n${details
        .map((detail) => `  - ${detail}`)
        .join('\n')}`,
    );
    this.name = 'ApplicationNameError';
    this.details = details;
  }
}

/** Returns every rule the candidate name violates (empty when valid). */
export function validateApplicationName(name: string): string[] {
  const violations: string[] = [];

  if (name.length < APPLICATION_NAME_MIN_LENGTH) {
    violations.push(
      `Must be at least ${APPLICATION_NAME_MIN_LENGTH} characters long.`,
    );
  }

  if (name.length > APPLICATION_NAME_MAX_LENGTH) {
    violations.push(
      `Must be at most ${APPLICATION_NAME_MAX_LENGTH} characters long.`,
    );
  }

  if (!APPLICATION_NAME_PATTERN.test(name)) {
    violations.push(
      'May only contain lowercase letters, numbers, and hyphens, and must start and end with a letter or number.',
    );
  }

  return violations;
}

export type ResolveApplicationNameInput = {
  /** Value from `publy publish --name <name>`, when provided. */
  flagName?: string;
  projectDirectory: string;
};

export async function resolveApplicationName(
  input: ResolveApplicationNameInput,
): Promise<ResolvedApplicationName> {
  const { flagName, projectDirectory } = input;

  if (flagName !== undefined) {
    const name = flagName.trim();
    assertValid(name, '--name');
    return { name, source: 'flag' };
  }

  const configuredName = await readPublyConfigName(projectDirectory);

  if (configuredName !== undefined) {
    const name = configuredName.trim();
    assertValid(name, 'publy.json');
    return { name, source: 'publy.json' };
  }

  const directoryName = sanitizeName(path.basename(projectDirectory));

  if (directoryName) {
    return { name: directoryName, source: 'directory' };
  }

  return {
    name: `app-${randomBytes(4).toString('hex')}`,
    source: 'generated',
  };
}

function assertValid(name: string, source: string): void {
  const violations = validateApplicationName(name);

  if (violations.length > 0) {
    throw new ApplicationNameError(source, violations);
  }
}

/**
 * Reads "name" from publy.json in the project root. Unknown properties are
 * ignored. A malformed file is treated as absent so publishing keeps working.
 */
async function readPublyConfigName(
  projectDirectory: string,
): Promise<string | undefined> {
  let raw: string;

  try {
    raw = await readFile(path.join(projectDirectory, 'publy.json'), 'utf8');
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
    console.warn('Warning: publy.json is not valid JSON; ignoring it.');
  }

  return undefined;
}

/**
 * Converts a free-form directory name into a valid application name, or
 * returns undefined when nothing usable remains.
 */
function sanitizeName(raw: string): string | undefined {
  const sanitized = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, APPLICATION_NAME_MAX_LENGTH)
    .replace(/-+$/g, '');

  return validateApplicationName(sanitized).length === 0
    ? sanitized
    : undefined;
}
