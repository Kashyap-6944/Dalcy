/**
 * Load `.env.production` without printing values.
 */
import fs from "node:fs/promises";
import path from "node:path";

export type ProductionEnv = Record<string, string>;

const SECRET_KEYS = new Set([
  "SESSION_SECRET",
  "POSTGRES_PASSWORD",
  "DATABASE_URL",
]);

export async function loadProductionEnvFile(
  repoRoot: string,
): Promise<{ path: string; env: ProductionEnv }> {
  const envPath = path.join(repoRoot, ".env.production");
  const raw = await fs.readFile(envPath, "utf8").catch(() => "");
  if (!raw.trim()) {
    throw new Error(
      `Missing ${envPath}. Copy .env.production.example to .env.production and fill in secrets.`,
    );
  }
  return { path: envPath, env: parseEnv(raw) };
}

export function parseEnv(raw: string): ProductionEnv {
  const env: ProductionEnv = {};
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) {
      continue;
    }
    const eq = trimmed.indexOf("=");
    if (eq <= 0) {
      continue;
    }
    const key = trimmed.slice(0, eq).trim();
    let value = trimmed.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    env[key] = value;
  }
  return env;
}

export function isSecretKey(key: string): boolean {
  return SECRET_KEYS.has(key) || /PASSWORD|SECRET|TOKEN/i.test(key);
}

export function redactValue(key: string, value: string): string {
  if (!value) {
    return "(empty)";
  }
  if (!isSecretKey(key)) {
    return value;
  }
  return `(set, ${value.length} chars)`;
}
