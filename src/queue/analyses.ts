/**
 * analyses.ts — queue for background analyses (complexity, counterexample).
 *
 * Same design as tasks.ts, deliberately: SKIP LOCKED claim, a lease renewed by heartbeat, and
 * `attempts` as a fencing token so a worker whose lease was reaped can never overwrite a result.
 * Workers claim analyses only when no judging task is waiting (see worker.ts): judging is
 * latency-sensitive, analyses are not.
 */
import { config } from '../config';
import { pool } from '../db';

export type AnalysisKind = 'complexity' | 'counterexample';

export interface ClaimedAnalysis {
  id: number;
  submissionId: number;
  kind: AnalysisKind;
  attempts: number;
  workerId: string;
}

export async function claimAnalysis(workerId: string): Promise<ClaimedAnalysis | null> {
  const r = await pool.query<{
    id: number;
    submission_id: number;
    kind: AnalysisKind;
    attempts: number;
  }>(
    `UPDATE analyses SET state = 'running', attempts = attempts + 1, worker_id = $1,
            lease_until = now() + ($2 || ' milliseconds')::interval,
            started_at = COALESCE(started_at, now())
      WHERE id = (SELECT id FROM analyses WHERE state = 'queued'
                   ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
      RETURNING id, submission_id, kind, attempts`,
    [workerId, String(config.leaseMs)],
  );
  const row = r.rows[0];
  return row
    ? {
        id: Number(row.id),
        submissionId: Number(row.submission_id),
        kind: row.kind,
        attempts: row.attempts,
        workerId,
      }
    : null;
}

const OWNED = `id = $1 AND attempts = $2 AND worker_id = $3 AND state = 'running'`;
const owner = (a: ClaimedAnalysis) => [a.id, a.attempts, a.workerId];

export async function renewAnalysisLease(a: ClaimedAnalysis): Promise<boolean> {
  const r = await pool.query(
    `UPDATE analyses SET lease_until = now() + ($4 || ' milliseconds')::interval WHERE ${OWNED}`,
    [...owner(a), String(config.leaseMs)],
  );
  return r.rowCount === 1;
}

/** Fenced: returns false if this worker no longer owns the analysis. */
export async function finishAnalysis(a: ClaimedAnalysis, result: unknown): Promise<boolean> {
  const r = await pool.query(
    `UPDATE analyses SET state = 'done', result = $4, error = NULL, finished_at = now(),
            lease_until = NULL WHERE ${OWNED}`,
    [...owner(a), JSON.stringify(result)],
  );
  return r.rowCount === 1;
}

/** retryable = infrastructure trouble (requeue until maxAttempts); else fail permanently. */
export async function failAnalysis(
  a: ClaimedAnalysis,
  error: string,
  retryable: boolean,
): Promise<'queued' | 'failed' | 'stale'> {
  const r = await pool.query<{ state: 'queued' | 'failed' }>(
    `UPDATE analyses SET state = CASE WHEN $4 AND attempts < $5 THEN 'queued' ELSE 'failed' END,
            error = $6, worker_id = NULL, lease_until = NULL,
            finished_at = CASE WHEN $4 AND attempts < $5 THEN NULL ELSE now() END
      WHERE ${OWNED} RETURNING state`,
    [...owner(a), retryable, config.maxAttempts, error.slice(0, 4000)],
  );
  return r.rows[0]?.state ?? 'stale';
}

/** Requeues analyses whose worker died (expired lease), or fails them after maxAttempts. */
export async function reapAnalyses(): Promise<number> {
  const r = await pool.query(
    `UPDATE analyses SET state = CASE WHEN attempts >= $1 THEN 'failed' ELSE 'queued' END,
            worker_id = NULL, lease_until = NULL, error = 'lease expired (worker died or hung)',
            finished_at = CASE WHEN attempts >= $1 THEN now() ELSE NULL END
      WHERE id IN (SELECT id FROM analyses WHERE state = 'running' AND lease_until < now()
                    FOR UPDATE SKIP LOCKED)`,
    [config.maxAttempts],
  );
  return r.rowCount ?? 0;
}
