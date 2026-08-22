/**
 * Environment configuration.
 *
 * Loads process env via dotenv and exposes typed, validated settings
 * used by the HTTP server. Keep secrets and runtime knobs here — not
 * scattered across the codebase.
 */
import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config();

/**
 * Parses PORT from the environment with a safe default.
 */
function resolvePort(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);

  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid PORT value: "${raw}"`);
  }

  return parsed;
}

export const env = {
  /** HTTP listen port. Defaults to 4000 when unset. */
  port: resolvePort(process.env.PORT, 4000),

  /** Node runtime mode. */
  nodeEnv: process.env.NODE_ENV ?? 'development',

  /** Service identity returned by health checks and future telemetry. */
  serviceName: 'Publy API',

  /** API version exposed to clients. */
  version: '0.1.0',

  /**
   * Absolute path to on-disk upload root.
   * Override with UPLOADS_DIR; defaults to <cwd>/uploads.
   */
  uploadsDir: path.resolve(process.env.UPLOADS_DIR ?? path.join(process.cwd(), 'uploads')),

  /** Maximum accepted upload size in bytes (250MB). */
  maxUploadBytes: 250 * 1024 * 1024,

  /**
   * Public origin for canonical app URLs served through Publy
   * (e.g. http://localhost:3000 → http://localhost:3000/p/billing).
   * Override with PUBLIC_APP_BASE_URL (preferred) or PUBLIC_SHARE_BASE_URL.
   */
  publicAppBaseUrl: (
    process.env.PUBLIC_APP_BASE_URL ??
    process.env.PUBLIC_SHARE_BASE_URL ??
    'http://localhost:3000'
  ).replace(/\/$/, ''),
} as const;

export type Env = typeof env;
