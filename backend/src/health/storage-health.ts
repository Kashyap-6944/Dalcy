/**
 * Lightweight storage readiness — directory access only, no tree scans.
 */
import fs from 'node:fs/promises';
import { constants } from 'node:fs';
import { env } from '../config/env';

export type StorageHealth =
  | { ok: true }
  | { ok: false; reason: string };

export async function pingStorage(): Promise<StorageHealth> {
  try {
    await fs.access(env.uploadsDir, constants.R_OK | constants.W_OK);
    await fs.access(env.generatedDir, constants.R_OK | constants.W_OK);
    return { ok: true };
  } catch {
    return {
      ok: false,
      reason: 'unwritable',
    };
  }
}
