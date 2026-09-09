/**
 * Redact secrets from log lines. Never print database passwords, session
 * secrets, or user-supplied runtime environment values.
 */
const DATABASE_URL_PATTERN = /postgresql:\/\/[^@\s/]+@/gi;
const KEY_VALUE_SECRET_PATTERN =
  /\b(SESSION_SECRET|DATABASE_URL|PASSWORD|SECRET|TOKEN|API_KEY)\s*[=:]\s*\S+/gi;

export function redactSecrets(value: string): string {
  return value
    .replace(DATABASE_URL_PATTERN, 'postgresql://***@')
    .replace(KEY_VALUE_SECRET_PATTERN, '$1=***');
}

export function redactUnknown(error: unknown): string {
  if (error instanceof Error) {
    return redactSecrets(error.message);
  }
  return redactSecrets(String(error));
}
