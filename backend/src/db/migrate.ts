import { getPool } from './pool';
import { migrationId, migrationSql } from './migrations/001-init';
import {
  migrationId as migrationId002,
  migrationSql as migrationSql002,
} from './migrations/002-drop-invalid-deployment-ids';
import {
  migrationId as migrationId003,
  migrationSql as migrationSql003,
} from './migrations/003-auth';
import {
  migrationId as migrationId004,
  migrationSql as migrationSql004,
} from './migrations/004-plans';
import {
  migrationId as migrationId005,
  migrationSql as migrationSql005,
} from './migrations/005-admin-roles';
import {
  migrationId as migrationId006,
  migrationSql as migrationSql006,
} from './migrations/006-admin-controls';

type Migration = {
  id: string;
  sql: string;
};

const migrations: Migration[] = [
  { id: migrationId, sql: migrationSql },
  { id: migrationId002, sql: migrationSql002 },
  { id: migrationId003, sql: migrationSql003 },
  { id: migrationId004, sql: migrationSql004 },
  { id: migrationId005, sql: migrationSql005 },
  { id: migrationId006, sql: migrationSql006 },
];

export async function runMigrations(): Promise<string[]> {
  const pool = getPool();

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )
  `);

  const applied = await pool.query<{ id: string }>(
    'SELECT id FROM schema_migrations ORDER BY id ASC',
  );
  const appliedIds = new Set(applied.rows.map((row: { id: string }) => row.id));
  const ran: string[] = [];

  for (const migration of migrations) {
    if (appliedIds.has(migration.id)) {
      continue;
    }

    await pool.query('BEGIN');
    try {
      await pool.query(migration.sql);
      await pool.query('INSERT INTO schema_migrations (id) VALUES ($1)', [
        migration.id,
      ]);
      await pool.query('COMMIT');
      ran.push(migration.id);
    } catch (error) {
      await pool.query('ROLLBACK');
      throw error;
    }
  }

  return ran;
}
