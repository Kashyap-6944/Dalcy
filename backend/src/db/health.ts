/**
 * Dependency health for readiness probes.
 *
 * /health is process liveness. /ready fails when PostgreSQL cannot be reached.
 */
import { isDatabaseConfigured, query } from './pool';

export type DatabaseHealth =
  | { ok: true }
  | { ok: false; reason: 'not_configured' | 'unreachable' };

export async function pingDatabase(): Promise<DatabaseHealth> {
  if (!isDatabaseConfigured()) {
    return { ok: false, reason: 'not_configured' };
  }

  try {
    await query('SELECT 1');
    return { ok: true };
  } catch {
    return { ok: false, reason: 'unreachable' };
  }
}
