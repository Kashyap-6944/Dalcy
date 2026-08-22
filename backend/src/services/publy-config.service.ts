/**
 * publy.json configuration.
 *
 * Reads user-defined environment variables and optional publish metadata
 * so Share Pages can present a title, description, and imagery without
 * requiring a separate CMS.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { deploymentLog } from './deployment-log.service';
import type { ProjectPublishMetadata } from './project-registry.service';

const ENV_KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;
const MAX_ENV_VARS = 32;
const MAX_ENV_VALUE_LENGTH = 1024;

/** Publy manages these itself; user overrides would break port mapping. */
const RESERVED_ENV_KEYS = new Set(['PORT']);

/**
 * Returns the validated `env` map from `<projectPath>/publy.json`, or an
 * empty object when the file or the property is absent.
 */
export async function readProjectEnvironment(
  deploymentId: string,
  projectPath: string,
): Promise<Record<string, string>> {
  const parsed = await readPublyJson(deploymentId, projectPath);

  if (!parsed || typeof parsed !== 'object' || !('env' in parsed)) {
    return {};
  }

  const rawEnv = (parsed as { env: unknown }).env;

  if (!rawEnv || typeof rawEnv !== 'object' || Array.isArray(rawEnv)) {
    warn(deploymentId, 'publy.json "env" must be an object; ignoring it.');
    return {};
  }

  const environment: Record<string, string> = {};

  for (const [key, value] of Object.entries(rawEnv as Record<string, unknown>)) {
    if (Object.keys(environment).length >= MAX_ENV_VARS) {
      warn(
        deploymentId,
        `publy.json "env" exceeds ${MAX_ENV_VARS} variables; ignoring the rest.`,
      );
      break;
    }

    if (!ENV_KEY_PATTERN.test(key)) {
      warn(deploymentId, `Ignoring invalid environment variable name "${key}".`);
      continue;
    }

    if (RESERVED_ENV_KEYS.has(key)) {
      warn(
        deploymentId,
        `Ignoring reserved environment variable "${key}" (managed by Publy).`,
      );
      continue;
    }

    if (typeof value !== 'string') {
      warn(
        deploymentId,
        `Ignoring environment variable "${key}": value must be a string.`,
      );
      continue;
    }

    if (value.length > MAX_ENV_VALUE_LENGTH) {
      warn(
        deploymentId,
        `Ignoring environment variable "${key}": value exceeds ${MAX_ENV_VALUE_LENGTH} characters.`,
      );
      continue;
    }

    environment[key] = value;
  }

  const count = Object.keys(environment).length;

  if (count > 0) {
    deploymentLog.write({
      deploymentId,
      source: 'UPLOAD',
      level: 'INFO',
      message: `Loaded ${count} environment variable(s) from publy.json.`,
    });
  }

  return environment;
}

/**
 * Reads optional `publish` presentation metadata from publy.json.
 *
 * ```json
 * {
 *   "name": "invoice-api",
 *   "publish": {
 *     "title": "Invoice API",
 *     "description": "Simple invoicing platform for freelancers.",
 *     "icon": "logo.png",
 *     "cover": "cover.png",
 *     "author": "Ada"
 *   }
 * }
 * ```
 */
export async function readPublishMetadata(
  deploymentId: string,
  projectPath: string,
): Promise<Partial<ProjectPublishMetadata> | null> {
  const parsed = await readPublyJson(deploymentId, projectPath);

  if (!parsed || typeof parsed !== 'object' || !('publish' in parsed)) {
    return null;
  }

  const raw = (parsed as { publish: unknown }).publish;

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    warn(deploymentId, 'publy.json "publish" must be an object; ignoring it.');
    return null;
  }

  const publish = raw as Record<string, unknown>;
  const metadata: Partial<ProjectPublishMetadata> = {};

  if (typeof publish.title === 'string') {
    metadata.title = publish.title;
  }
  if (typeof publish.description === 'string') {
    metadata.description = publish.description;
  }
  if (typeof publish.icon === 'string') {
    metadata.icon = publish.icon;
  }
  if (typeof publish.cover === 'string') {
    metadata.cover = publish.cover;
  }
  // author → publishedBy on the Share Page
  if (typeof publish.author === 'string') {
    metadata.publishedBy = publish.author;
  } else if (typeof publish.publishedBy === 'string') {
    metadata.publishedBy = publish.publishedBy;
  }

  if (Object.keys(metadata).length === 0) {
    return null;
  }

  deploymentLog.write({
    deploymentId,
    source: 'UPLOAD',
    level: 'INFO',
    message: 'Loaded publish metadata from publy.json.',
  });

  return metadata;
}

async function readPublyJson(
  deploymentId: string,
  projectPath: string,
): Promise<unknown> {
  let raw: string;

  try {
    raw = await fs.readFile(path.join(projectPath, 'publy.json'), 'utf8');
  } catch {
    return null;
  }

  try {
    return JSON.parse(raw) as unknown;
  } catch {
    warn(deploymentId, 'publy.json is not valid JSON; ignoring file.');
    return null;
  }
}

function warn(deploymentId: string, message: string): void {
  deploymentLog.write({
    deploymentId,
    source: 'UPLOAD',
    level: 'WARNING',
    message,
  });
}
