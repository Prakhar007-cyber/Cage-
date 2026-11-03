/**
 * db.ts — Postgres access: one shared pool, a transaction helper, and the migration runner.
 *
 * Raw SQL with `pg` keeps every query visible and explainable (no ORM magic). `tx()` guarantees
 * BEGIN/COMMIT/ROLLBACK pairing so callers cannot leak a half-open transaction.
 */
import pg from 'pg';
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from './config';

// BIGINT columns come back as strings by default; our ids fit comfortably in a JS number.
pg.types.setTypeParser(20, (v) => Number(v));

export const pool = new pg.Pool({ connectionString: config.databaseUrl, max: 20 });

export type Db = pg.Pool | pg.PoolClient;

export async function tx<T>(fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

/** Applies migrations/*.sql in name order, each exactly once, recorded in schema_migrations. */
export async function migrate(): Promise<string[]> {
  await pool.query(
    'CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, applied_at TIMESTAMPTZ NOT NULL DEFAULT now())',
  );
  const dir = path.join(ROOT_DIR, 'migrations');
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const applied: string[] = [];
  for (const file of files) {
    const done = await pool.query('SELECT 1 FROM schema_migrations WHERE name = $1', [file]);
    if (done.rowCount) continue;
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    await tx(async (c) => {
      await c.query(sql);
      await c.query('INSERT INTO schema_migrations (name) VALUES ($1)', [file]);
    });
    applied.push(file);
  }
  return applied;
}

export async function bumpCounter(name: string, by = 1): Promise<void> {
  await pool.query(
    `INSERT INTO counters (name, value) VALUES ($1, $2)
     ON CONFLICT (name) DO UPDATE SET value = counters.value + EXCLUDED.value`,
    [name, by],
  );
}
