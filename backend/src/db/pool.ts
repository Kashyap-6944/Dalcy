/**
 * PostgreSQL pool. Created lazily so analyzer/planner tests can import
 * services without requiring a database.
 */
import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from 'pg';
import { env } from '../config/env';
import { redactUnknown } from '../config/redact';

let pool: Pool | null = null;
let persistenceReady = false;

/** True only after initializePersistence() — keeps unit tests memory-only. */
export function isPersistenceEnabled(): boolean {
  return persistenceReady;
}

export function isDatabaseConfigured(): boolean {
  return env.databaseUrl.length > 0;
}

export function markPersistenceReady(): void {
  persistenceReady = true;
}

export function markPersistenceStopped(): void {
  persistenceReady = false;
}

export function getPool(): Pool {
  if (!env.databaseUrl) {
    throw new Error(
      'DATABASE_URL is not set. Start PostgreSQL and copy backend/.env.example.',
    );
  }

  if (!pool) {
    pool = new Pool({
      connectionString: env.databaseUrl,
    });
    pool.on('error', (error) => {
      console.error('PostgreSQL pool error:', redactUnknown(error));
    });
  }

  return pool;
}

export async function query<T extends QueryResultRow = QueryResultRow>(
  text: string,
  params?: unknown[],
): Promise<QueryResult<T>> {
  return getPool().query<T>(text, params);
}

export async function withTransaction<T>(
  work: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await getPool().connect();

  try {
    await client.query('BEGIN');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}
