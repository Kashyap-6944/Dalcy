/**
 * Promote one existing user to ADMIN.
 *
 * Usage:
 *   pnpm grant-admin -- you@example.com
 *
 * Does not create accounts. Safe to run repeatedly.
 */
import { closePool, isDatabaseConfigured } from './pool';
import { runMigrations } from './migrate';
import { promoteAdminByEmail } from '../identity/admin-bootstrap';
import '../config/env';

async function main(): Promise<void> {
  const email = process.argv.slice(2).find((arg) => !arg.startsWith('-'));
  if (!email) {
    console.error('Usage: pnpm grant-admin -- you@example.com');
    process.exitCode = 1;
    return;
  }

  if (!isDatabaseConfigured()) {
    throw new Error('DATABASE_URL is required. See backend/.env.example.');
  }

  await runMigrations();
  const result = await promoteAdminByEmail(email);

  if (result.status === 'not_found') {
    console.error(
      `No user with email ${result.email}. Sign up first, then run this again.`,
    );
    process.exitCode = 1;
    return;
  }

  if (result.status === 'already_admin') {
    console.log(`${result.user.email} is already ADMIN.`);
    return;
  }

  console.log(`Promoted ${result.user.email} to ADMIN.`);
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await closePool();
  });
