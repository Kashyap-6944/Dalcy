/**
 * Node package-manager provisioning.
 *
 * Analyzer detects which manager the project uses (lockfiles). This module
 * decides how Publy makes that manager exist in a clean Node image before
 * any install/build/start command runs.
 *
 * npm ships with the official Node image. pnpm and Yarn do not — they are
 * installed via Corepack at a pinned version.
 */
import type { PackageManager } from './project-analyzer.service';

/** Pinned when the project has a pnpm lockfile but no packageManager field. */
export const DEFAULT_PNPM_VERSION = '9.15.0';

/** Pinned for classic yarn.lock (no __metadata, no packageManager field). */
export const DEFAULT_YARN_CLASSIC_VERSION = '1.22.22';

/** Pinned for Yarn Berry lockfiles without a packageManager field. */
export const DEFAULT_YARN_BERRY_VERSION = '4.6.0';

export type PackageManagerVersionSource =
  | 'packageManager-field'
  | 'default-policy'
  | 'bundled'
  | 'none';

export type PackageManagerProvisioning = 'corepack' | 'bundled' | 'none';

export type ParsedPackageManagerField = {
  name: 'npm' | 'pnpm' | 'yarn' | 'bun';
  version: string;
};

export type NodePackageManagerProvision = {
  packageManager: PackageManager;
  packageManagerVersion: string | null;
  packageManagerVersionSource: PackageManagerVersionSource;
  packageManagerProvisioning: PackageManagerProvisioning;
  /** Dockerfile RUN bodies (no `RUN` prefix), executed before COPY. */
  provisionCommands: string[];
};

export type NodePackageManagerProvisionError = {
  error: string;
  packageManager: PackageManager;
  requestedVersion: string | null;
};

export type ResolveProvisionInput = {
  packageManager: PackageManager;
  /** Raw package.json "packageManager" field, if present. */
  packageManagerField?: string | null;
  /** True when yarn.lock is Yarn Berry (`__metadata`). */
  yarnBerry?: boolean;
};

/**
 * Parse Corepack's packageManager field (`pnpm@9.15.0` or with a sha suffix).
 */
export function parsePackageManagerField(
  raw: unknown,
): ParsedPackageManagerField | null {
  if (typeof raw !== 'string') return null;
  const match = raw.trim().match(/^(npm|pnpm|yarn|bun)@([^+\s]+)/i);
  if (!match) return null;

  const name = match[1]?.toLowerCase() as ParsedPackageManagerField['name'];
  const version = match[2]?.trim();
  if (!name || !version) return null;
  if (!/^\d+(\.\d+){0,3}(-[0-9A-Za-z.-]+)?$/.test(version)) return null;

  return { name, version };
}

export function isYarnBerryLockfile(contents: string): boolean {
  return contents.includes('__metadata:');
}

export function isYarnBerryVersion(version: string | null): boolean {
  if (!version) return false;
  const major = Number.parseInt(version.split('.')[0] ?? '', 10);
  return Number.isFinite(major) && major >= 2;
}

/**
 * Resolve how to provision the detected Node package manager.
 * Returns an error instead of a plan that would emit an unusable Dockerfile.
 */
export function resolveNodePackageManagerProvision(
  input: ResolveProvisionInput,
): NodePackageManagerProvision | NodePackageManagerProvisionError {
  const packageManager = input.packageManager;
  const parsedField = parsePackageManagerField(input.packageManagerField);

  if (packageManager === 'unknown' || packageManager === 'pip') {
    return {
      packageManager,
      packageManagerVersion: null,
      packageManagerVersionSource: 'none',
      packageManagerProvisioning: 'none',
      provisionCommands: [],
    };
  }

  if (packageManager === 'npm') {
    const version =
      parsedField?.name === 'npm' ? parsedField.version : null;
    return {
      packageManager: 'npm',
      packageManagerVersion: version,
      packageManagerVersionSource: version ? 'packageManager-field' : 'bundled',
      packageManagerProvisioning: 'bundled',
      provisionCommands: [],
    };
  }

  if (packageManager === 'bun') {
    const requested =
      parsedField?.name === 'bun' ? parsedField.version : null;
    return {
      error: describeUnsupportedManager('bun', requested),
      packageManager: 'bun',
      requestedVersion: requested,
    };
  }

  if (packageManager === 'pnpm') {
    const fromField =
      parsedField?.name === 'pnpm' ? parsedField.version : null;
    const version = fromField ?? DEFAULT_PNPM_VERSION;
    return corepackProvision('pnpm', version, fromField ? 'packageManager-field' : 'default-policy');
  }

  if (packageManager === 'yarn') {
    const fromField =
      parsedField?.name === 'yarn' ? parsedField.version : null;
    const version =
      fromField ??
      (input.yarnBerry ? DEFAULT_YARN_BERRY_VERSION : DEFAULT_YARN_CLASSIC_VERSION);
    return corepackProvision(
      'yarn',
      version,
      fromField ? 'packageManager-field' : 'default-policy',
    );
  }

  return {
    error: describeUnsupportedManager(packageManager, null),
    packageManager,
    requestedVersion: null,
  };
}

export function isProvisionError(
  value: NodePackageManagerProvision | NodePackageManagerProvisionError,
): value is NodePackageManagerProvisionError {
  return 'error' in value;
}

/**
 * True when a shell command invokes `binary` as a program (not a substring).
 */
export function commandInvokesBinary(command: string, binary: string): boolean {
  if (!command.trim() || !binary) return false;
  const escaped = binary.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(`(?:^|[\\s;&|])${escaped}(?:\\s|$)`);
  return pattern.test(command);
}

export function nodeCommandsNeedProvisionedBinary(
  commands: Array<string | undefined | null>,
): 'pnpm' | 'yarn' | 'bun' | null {
  const joined = commands.filter(Boolean).join(' ; ');
  if (commandInvokesBinary(joined, 'pnpm')) return 'pnpm';
  if (commandInvokesBinary(joined, 'yarn')) return 'yarn';
  if (commandInvokesBinary(joined, 'bun')) return 'bun';
  return null;
}

export function formatVersionSourceLabel(
  source: PackageManagerVersionSource,
): string {
  switch (source) {
    case 'packageManager-field':
      return 'from package.json packageManager field';
    case 'default-policy':
      return 'Publy default';
    case 'bundled':
      return 'bundled with the Node image';
    default:
      return source;
  }
}

export function describeMissingBinaryFailure(input: {
  packageManager: string;
  packageManagerVersion: string | null;
  packageManagerProvisioning: string;
  provisionCommands: string[];
  dockerError: string;
}): string {
  const version = input.packageManagerVersion ?? '(unspecified)';
  const provision =
    input.provisionCommands.length > 0
      ? input.provisionCommands.join(' && ')
      : '(none — this Dockerfile did not provision the package manager)';

  return [
    `Publy detected ${input.packageManager} but the build environment did not have it available.`,
    '',
    `Stage: docker-build`,
    `Package manager: ${input.packageManager}`,
    `Requested version: ${version}`,
    `Provisioning: ${input.packageManagerProvisioning}`,
    `Provisioning command: ${provision}`,
    '',
    `Docker reported: ${input.dockerError}`,
    '',
    `The official Node image does not include ${input.packageManager}. Publy must install it before any ${input.packageManager} command runs.`,
  ].join('\n');
}

function corepackProvision(
  packageManager: 'pnpm' | 'yarn',
  version: string,
  source: PackageManagerVersionSource,
): NodePackageManagerProvision {
  return {
    packageManager,
    packageManagerVersion: version,
    packageManagerVersionSource: source,
    packageManagerProvisioning: 'corepack',
    provisionCommands: [
      `corepack enable && corepack prepare ${packageManager}@${version} --activate`,
    ],
  };
}

function describeUnsupportedManager(
  packageManager: string,
  requestedVersion: string | null,
): string {
  const versionLine = requestedVersion
    ? `Requested version: ${requestedVersion}`
    : 'Requested version: (none)';

  return [
    `Publy detected ${packageManager} but cannot provision it in the Node build image.`,
    '',
    `Stage: runtime-plan`,
    `Package manager: ${packageManager}`,
    versionLine,
    '',
    'Supported Node package managers: npm (bundled), pnpm (Corepack), Yarn (Corepack).',
    `Switch this project to npm, pnpm, or Yarn, or add a lockfile Publy can provision.`,
  ].join('\n');
}

export const COREPACK_PROMPT_ENV = {
  COREPACK_ENABLE_DOWNLOAD_PROMPT: '0',
} as const;
