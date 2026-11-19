/**
 * metrics.ts — the /metrics JSON. Computed from Postgres (so it is correct across processes),
 * plus the warm-pool stats of the current process.
 */
import { pool } from '../db';
import type { WarmPool } from '../sandbox/pool';

export const metricsState: { pool: WarmPool | null } = { pool: null };

export async function collectMetrics() {
  const [states, verdicts, latency, counters, analyses] = await Promise.all([
    pool.query<{ state: string; n: number }>(
      'SELECT state, count(*)::int AS n FROM tasks GROUP BY state',
    ),
    pool.query<{ verdict: string; n: number }>(
      `SELECT verdict, count(*)::int AS n FROM submissions WHERE verdict IS NOT NULL GROUP BY verdict`,
    ),
    // Percentiles over the most recent 1000 finished tasks.
    pool.query<{ wait_p50: number; wait_p99: number; run_p50: number; run_p99: number }>(
      `WITH recent AS (
         SELECT extract(epoch FROM started_at - created_at) * 1000 AS wait_ms,
                extract(epoch FROM finished_at - started_at) * 1000 AS run_ms
           FROM tasks WHERE state = 'done' AND finished_at IS NOT NULL
          ORDER BY finished_at DESC LIMIT 1000)
       SELECT percentile_cont(0.5) WITHIN GROUP (ORDER BY wait_ms) AS wait_p50,
              percentile_cont(0.99) WITHIN GROUP (ORDER BY wait_ms) AS wait_p99,
              percentile_cont(0.5) WITHIN GROUP (ORDER BY run_ms) AS run_p50,
              percentile_cont(0.99) WITHIN GROUP (ORDER BY run_ms) AS run_p99
         FROM recent`,
    ),
    pool.query<{ name: string; value: number }>('SELECT name, value FROM counters'),
    pool.query<{ state: string; n: number }>(
      'SELECT state, count(*)::int AS n FROM analyses GROUP BY state',
    ),
  ]);
  const byState = Object.fromEntries(states.rows.map((r) => [r.state, r.n]));
  const l = latency.rows[0];
  const round = (x: number | null | undefined) => (x == null ? null : Math.round(x));
  return {
    queueDepth: byState.queued ?? 0,
    inFlight: byState.running ?? 0,
    deadLettered: byState.dead ?? 0,
    completed: byState.done ?? 0,
    verdicts: Object.fromEntries(verdicts.rows.map((r) => [r.verdict, r.n])),
    queueWaitMs: { p50: round(l?.wait_p50), p99: round(l?.wait_p99) },
    runLatencyMs: { p50: round(l?.run_p50), p99: round(l?.run_p99) },
    counters: Object.fromEntries(counters.rows.map((r) => [r.name, Number(r.value)])),
    analyses: Object.fromEntries(analyses.rows.map((r) => [r.state, r.n])),
    janitorKills: Number(counters.rows.find((r) => r.name === 'janitor_kills')?.value ?? 0),
    warmPool: metricsState.pool
      ? { idle: metricsState.pool.size(), ...metricsState.pool.stats }
      : null,
  };
}
