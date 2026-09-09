/**
 * CLI session credentials. Browser sessions use an HTTP-only cookie;
 * the CLI stores the same session token under ~/.publy/credentials.json
 * or PUBLY_SESSION_TOKEN.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export type CliCredentials = {
  apiUrl: string;
  token: string;
  email: string;
};

function credentialsPath(): string {
  return (
    process.env.PUBLY_CREDENTIALS_PATH ??
    path.join(os.homedir(), '.publy', 'credentials.json')
  );
}

export function readCredentials(): CliCredentials | null {
  const fromEnv = (process.env.PUBLY_SESSION_TOKEN ?? '').trim();
  if (fromEnv) {
    return {
      apiUrl: process.env.PUBLY_API_URL ?? 'http://localhost:4000',
      token: fromEnv,
      email: process.env.PUBLY_ACCOUNT_EMAIL ?? '',
    };
  }

  try {
    const raw = fs.readFileSync(credentialsPath(), 'utf8');
    const parsed = JSON.parse(raw) as Partial<CliCredentials>;
    if (!parsed.token) {
      return null;
    }
    return {
      apiUrl: parsed.apiUrl ?? process.env.PUBLY_API_URL ?? 'http://localhost:4000',
      token: parsed.token,
      email: parsed.email ?? '',
    };
  } catch {
    return null;
  }
}

export function writeCredentials(credentials: CliCredentials): void {
  const filePath = credentialsPath();
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, `${JSON.stringify(credentials, null, 2)}\n`, {
    mode: 0o600,
  });
}

export function readStoredToken(): string | undefined {
  return readCredentials()?.token;
}

export function clearCredentials(): void {
  try {
    fs.unlinkSync(credentialsPath());
  } catch {
    // already gone
  }
}
