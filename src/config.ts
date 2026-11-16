/**
 * config.ts — validated runtime configuration.
 *
 * Every tunable lives here and is parsed with Zod from environment variables, so a typo such as
 * WORKERS=abc fails fast at startup instead of causing strange behaviour later.
 */
import { z } from 'zod';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const num = (def: number) => z.coerce.number().int().nonnegative().default(def);

const schema = z.object({
  DATABASE_URL: z.string().default('postgres://cage:cage@localhost:55432/cage'),
  PORT: num(4100),
  WORKERS: num(2),
  POOL_MIN: num(1),
  POOL_MAX: num(4),
  POOL_ENABLED: z.enum(['0', '1']).default('1'),
  LEASE_MS: num(30_000),
  MAX_ATTEMPTS: num(3),
  REAPER_INTERVAL_MS: num(5_000),
  JANITOR_INTERVAL_MS: num(15_000),
  QUEUE_LIMIT: num(500),
  RATE_LIMIT_PER_MIN: num(30),
  BATCH_SIZE: num(5),
  EARLY_STOP: z.enum(['0', '1']).default('1'),
  BORDERLINE_RERUN: z.enum(['0', '1']).default('1'),
  HOSTNAME_OVERRIDE: z.string().optional(),
});

const env = schema.parse(process.env);

export const ROOT_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  databaseUrl: env.DATABASE_URL,
  port: env.PORT,
  workers: env.WORKERS,
  pool: { enabled: env.POOL_ENABLED === '1', min: env.POOL_MIN, max: env.POOL_MAX },
  leaseMs: env.LEASE_MS,
  maxAttempts: env.MAX_ATTEMPTS,
  reaperIntervalMs: env.REAPER_INTERVAL_MS,
  janitorIntervalMs: env.JANITOR_INTERVAL_MS,
  queueLimit: env.QUEUE_LIMIT,
  rateLimitPerMin: env.RATE_LIMIT_PER_MIN,
  batchSize: Math.max(1, env.BATCH_SIZE),
  earlyStop: env.EARLY_STOP === '1',
  borderlineRerun: env.BORDERLINE_RERUN === '1',
  host: env.HOSTNAME_OVERRIDE ?? os.hostname(),
  /**
   * Which deployment owns a container: derived from the database it uses. Two Cage instances on
   * one Docker daemon (e.g. a dev server and the test suite) must not sweep each other's
   * containers, because a task id only means something in its own database.
   */
  instance: createHash('sha256').update(env.DATABASE_URL).digest('hex').slice(0, 12),
  seccompProfile: path.join(ROOT_DIR, 'seccomp', 'cage.json'),
  /** Linux needs nothing special; Docker Desktop (win32/darwin) runs containers inside a VM. */
  platform: process.platform === 'linux' ? 'linux-native' : `docker-desktop-${process.platform}`,
};

export type Config = typeof config;
