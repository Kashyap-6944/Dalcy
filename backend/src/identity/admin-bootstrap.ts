/**
 * Explicit, repeatable promotion of one existing account to ADMIN.
 *
 * Never creates users. Never promotes anyone except the exact email
 * passed in. Safe to run on every boot when ADMIN_BOOTSTRAP_EMAIL is set.
 */
import { userRepository } from './user.repository';
import type { UserRecord } from './user.types';

export type AdminBootstrapResult =
  | { status: 'promoted'; user: UserRecord }
  | { status: 'already_admin'; user: UserRecord }
  | { status: 'not_found'; email: string };

export function normalizeBootstrapEmail(value: string): string {
  return value.trim().toLowerCase();
}

export async function promoteAdminByEmail(
  rawEmail: string,
): Promise<AdminBootstrapResult> {
  const email = normalizeBootstrapEmail(rawEmail);
  if (!email) {
    return { status: 'not_found', email };
  }

  const user = await userRepository.getByEmail(email);
  if (!user) {
    return { status: 'not_found', email };
  }

  if (user.role === 'ADMIN') {
    return { status: 'already_admin', user };
  }

  const updated = await userRepository.updateRole(user.id, 'ADMIN');
  return { status: 'promoted', user: updated ?? { ...user, role: 'ADMIN' } };
}

export async function applyAdminBootstrap(
  email: string | undefined,
): Promise<AdminBootstrapResult | undefined> {
  if (!email) {
    return undefined;
  }

  const result = await promoteAdminByEmail(email);
  if (result.status === 'not_found') {
    console.warn(
      `ADMIN_BOOTSTRAP_EMAIL=${result.email} matches no user. Sign up first, then restart or run pnpm grant-admin.`,
    );
    return result;
  }

  if (result.status === 'promoted') {
    console.log(`Promoted ${result.user.email} to ADMIN.`);
  }

  return result;
}
