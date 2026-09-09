/**
 * Environment configuration.
 *
 * Loads process env via dotenv and exposes typed, validated settings
 * used by the HTTP server. Keep secrets and runtime knobs here — not
 * scattered across the codebase.
 *
 * Development defaults stay on localhost. Production requires an explicit
 * public origin and must not silently fall back to localhost.
 */
import path from 'node:path';
import dotenv from 'dotenv';

const backendEnvPath = path.resolve(__dirname, '../../.env');
dotenv.config({ path: backendEnvPath });
dotenv.config();

export type PublyEnvName = 'development' | 'production';
export type RuntimeProxyMode = 'loopback' | 'network';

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

function resolvePositiveInt(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }

  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new Error(`Invalid integer value: "${raw}"`);
  }
  return parsed;
}

function resolvePublyEnv(): PublyEnvName {
  const explicit = (process.env.PUBLY_ENV ?? '').trim().toLowerCase();
  if (explicit === 'production' || explicit === 'prod') {
    return 'production';
  }
  if (explicit === 'development' || explicit === 'dev') {
    return 'development';
  }
  return (process.env.NODE_ENV ?? 'development') === 'production'
    ? 'production'
    : 'development';
}

function resolveOrigins(raw: string): string[] {
  const origins = raw
    .split(',')
    .map((origin) => origin.trim().replace(/\/$/, ''))
    .filter(Boolean);
  return origins.length > 0 ? origins : ['http://localhost:3000'];
}

function resolveSameSite(
  raw: string | undefined,
): 'lax' | 'strict' | 'none' {
  const value = (raw ?? 'lax').trim().toLowerCase();
  if (value === 'lax' || value === 'strict' || value === 'none') {
    return value;
  }
  throw new Error(`Invalid AUTH_COOKIE_SAMESITE: "${raw}"`);
}

function isProductionLike(): boolean {
  return resolvePublyEnv() === 'production';
}

const WEAK_SESSION_SECRETS = new Set([
  'dev-only-session-secret-change-me',
  'change-me-in-production',
  'replace-with-a-long-random-string',
]);

function resolveSessionSecret(): string {
  const raw = (process.env.SESSION_SECRET ?? '').trim();

  if (isProductionLike()) {
    if (!raw) {
      throw new Error(
        'SESSION_SECRET is required when PUBLY_ENV or NODE_ENV is production.',
      );
    }
    if (raw.length < 32) {
      throw new Error(
        'SESSION_SECRET must be at least 32 characters in production.',
      );
    }
    if (WEAK_SESSION_SECRETS.has(raw)) {
      throw new Error(
        'SESSION_SECRET must not use a documented example or development placeholder.',
      );
    }
    return raw;
  }

  return raw || 'dev-only-session-secret-change-me';
}

function isLoopbackHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase();
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host === '[::1]'
  );
}

function resolvePublicAppBaseUrl(): string {
  const raw = (
    process.env.PUBLY_PUBLIC_URL ??
    process.env.PUBLIC_APP_BASE_URL ??
    process.env.PUBLIC_SHARE_BASE_URL ??
    ''
  )
    .trim()
    .replace(/\/$/, '');

  if (!raw) {
    if (isProductionLike()) {
      throw new Error(
        'PUBLY_PUBLIC_URL (or PUBLIC_APP_BASE_URL) is required in production.',
      );
    }
    return 'http://localhost:3000';
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error(`Invalid public URL: "${raw}"`);
  }

  if (isProductionLike()) {
    if (parsed.protocol !== 'https:') {
      throw new Error(
        'PUBLY_PUBLIC_URL must use https:// in production.',
      );
    }
    if (isLoopbackHostname(parsed.hostname)) {
      throw new Error(
        'PUBLY_PUBLIC_URL must be a real public origin in production, not localhost.',
      );
    }
    if (parsed.username || parsed.password) {
      throw new Error('PUBLY_PUBLIC_URL must not include credentials.');
    }
    const extraPath = parsed.pathname.replace(/\/$/, '');
    if (extraPath || parsed.search || parsed.hash) {
      throw new Error(
        'PUBLY_PUBLIC_URL must be an origin only (https://host), with no path or query.',
      );
    }
  }

  return raw;
}

function resolveStoragePath(): string {
  const raw = (process.env.PUBLY_STORAGE_PATH ?? '').trim();
  return path.resolve(raw || process.cwd());
}

function resolveRuntimeProxyMode(): RuntimeProxyMode {
  const raw = (process.env.PUBLY_RUNTIME_PROXY_MODE ?? 'loopback')
    .trim()
    .toLowerCase();
  if (raw === 'network' || raw === 'docker-dns' || raw === 'dns') {
    return 'network';
  }
  return 'loopback';
}

function resolveRuntimeBind(): string {
  const raw = (process.env.PUBLY_RUNTIME_BIND ?? '127.0.0.1').trim();
  return raw.length > 0 ? raw : '127.0.0.1';
}

function resolveRuntimeMemoryLimit(): string {
  const raw = (process.env.PUBLY_RUNTIME_MEMORY_LIMIT ?? '512m').trim();
  return raw.length > 0 ? raw : '512m';
}

function resolveRuntimeCpuLimit(): string {
  const raw = (process.env.PUBLY_RUNTIME_CPU_LIMIT ?? '0.5').trim();
  return raw.length > 0 ? raw : '0.5';
}

const publyEnv = resolvePublyEnv();
const storagePath = resolveStoragePath();
const publicAppBaseUrl = resolvePublicAppBaseUrl();

export const env = {
  /** HTTP listen port. Defaults to 4000 when unset. */
  port: resolvePort(process.env.PORT, 4000),

  /** Node runtime mode. */
  nodeEnv: process.env.NODE_ENV ?? 'development',

  /**
   * Publy deployment environment. Prefer PUBLY_ENV; falls back to NODE_ENV.
   * development → localhost defaults; production → public URL required.
   */
  publyEnv,

  isProduction: publyEnv === 'production',

  /** Service identity returned by health checks and future telemetry. */
  serviceName: 'Publy API',

  /** API version exposed to clients. */
  version: '0.1.0',

  /**
   * Durable filesystem root for uploads and generated Dockerfiles.
   * Override with PUBLY_STORAGE_PATH (e.g. /var/lib/publy).
   */
  storagePath,

  /**
   * Absolute path to on-disk upload root (ZIPs + extracted projects).
   * Override with UPLOADS_DIR; defaults to <storagePath>/uploads.
   */
  uploadsDir: path.resolve(
    process.env.UPLOADS_DIR ?? path.join(storagePath, 'uploads'),
  ),

  /**
   * Absolute path for generated Dockerfiles.
   * Override with GENERATED_DIR; defaults to <storagePath>/generated.
   */
  generatedDir: path.resolve(
    process.env.GENERATED_DIR ?? path.join(storagePath, 'generated'),
  ),

  /** Maximum accepted upload size in bytes (250MB). */
  maxUploadBytes: 250 * 1024 * 1024,

  /**
   * Public origin for canonical app URLs served through Publy
   * (https://publy.example.com → https://publy.example.com/p/billing).
   * Set PUBLY_PUBLIC_URL (preferred) or PUBLIC_APP_BASE_URL.
   */
  publicAppBaseUrl,

  /**
   * Named Docker network for user application containers.
   * PostgreSQL must not join this network.
   */
  runtimeNetwork: (
    process.env.PUBLY_RUNTIME_NETWORK ?? 'publy-runtime'
  ).trim() || 'publy-runtime',

  /**
   * Host IP used when publishing container ports. Loopback by default so
   * user apps are not a public publishing interface.
   */
  runtimeBind: resolveRuntimeBind(),

  /**
   * Hostname the API uses to reach a published container port.
   * Host-run API: 127.0.0.1. API-in-Docker: host.docker.internal.
   */
  runtimeProxyHost: (
    process.env.PUBLY_RUNTIME_PROXY_HOST ?? '127.0.0.1'
  ).trim() || '127.0.0.1',

  /**
   * loopback → http://<runtimeProxyHost>:<hostPort>
   * network  → http://<containerName>:<containerPort> on PUBLY_RUNTIME_NETWORK
   */
  runtimeProxyMode: resolveRuntimeProxyMode(),

  /**
   * Max simultaneous Docker builds in this API process.
   * Single-host beta queue — not distributed.
   */
  maxConcurrentBuilds: resolvePositiveInt(
    process.env.PUBLY_MAX_CONCURRENT_BUILDS,
    1,
  ),

  /** Docker build abort after this many seconds. */
  buildTimeoutSeconds: resolvePositiveInt(
    process.env.PUBLY_BUILD_TIMEOUT_SECONDS,
    600,
  ),

  /**
   * `docker run --memory` for published apps (e.g. 512m).
   * Not a hard multi-tenant sandbox.
   */
  runtimeMemoryLimit: resolveRuntimeMemoryLimit(),

  /** `docker run --cpus` for published apps (e.g. 0.5). */
  runtimeCpuLimit: resolveRuntimeCpuLimit(),

  /**
   * PostgreSQL connection string. Required when the API process boots.
   * Analyzer/planner unit tests may omit it and stay memory-only.
   */
  databaseUrl: (process.env.DATABASE_URL ?? '').trim(),

  /**
   * Allowed browser origins for credentialed CORS.
   * Comma-separated. Defaults to the public app origin.
   */
  frontendOrigins: resolveOrigins(
    process.env.FRONTEND_ORIGIN ??
      process.env.PUBLY_PUBLIC_URL ??
      process.env.PUBLIC_APP_BASE_URL ??
      'http://localhost:3000',
  ),

  /**
   * Used to derive session token hashes. Required in production.
   * Development falls back to a local-only default — never use it in prod.
   */
  sessionSecret: resolveSessionSecret(),

  /** Session lifetime in days. */
  sessionTtlDays: resolvePositiveInt(process.env.SESSION_TTL_DAYS, 30),

  cookieName: (process.env.SESSION_COOKIE_NAME ?? 'publy_session').trim(),

  cookieSecure:
    process.env.AUTH_COOKIE_SECURE === '1' ||
    process.env.NODE_ENV === 'production' ||
    publyEnv === 'production',

  cookieSameSite: resolveSameSite(process.env.AUTH_COOKIE_SAMESITE),

  /**
   * When "1", keep the historical publy-local-user row for old fixtures.
   * Never authenticates requests as that user.
   */
  seedDevUser: process.env.AUTH_SEED_DEV_USER === '1',

  /**
   * Exact email of an existing user to promote to ADMIN on boot.
   * Empty / unset does nothing. Never creates accounts.
   */
  adminBootstrapEmail: (process.env.ADMIN_BOOTSTRAP_EMAIL ?? '')
    .trim()
    .toLowerCase() || undefined,
} as const;

export type Env = typeof env;
