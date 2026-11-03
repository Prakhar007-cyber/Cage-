/**
 * tasks.ts — the Postgres job queue.
 *
 * - claim():   UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED LIMIT 1). Concurrent workers
 *              never block on each other and never claim the same row.
 * - lease:     a claimed task carries lease_until; the worker renews it while judging. If the worker
 *              dies, the lease expires and reap() puts the task back (or dead-letters it).
 * - fencing:   `attempts` is incremented on every claim and acts as a fencing token. finalize() only
 *              succeeds for the (task, attempts, worker) that currently owns it, so a slow "zombie"
 *              worker whose lease was taken over can never write a second verdict.
 */
import { bumpCounter, pool, tx, type Db } from '../db';
import { config } from '../config';
import type { JudgeOutcome } from '../judge/judge';

export interface ClaimedTask {
  id: number;
  submissionId: number;
  attempts: number;
  workerId: string;
}

export async function enqueue(db: Db, submissionId: number): Promise<void> {
  await db.query('INSERT INTO tasks (submission_id) VALUES ($1)', [submissionId]);
}

export async function claim(workerId: string): Promise<ClaimedTask | null> {
  return tx(async (c) => {
    const r = await c.query<{ id: number; submission_id: number; attempts: number }>(
      `UPDATE tasks SET state = 'running', attempts = attempts + 1, worker_id = $1,
              lease_until = now() + ($2 || ' milliseconds')::interval,
              started_at = COALESCE(started_at, now())
        WHERE id = (SELECT id FROM tasks
                     WHERE state = 'queued' AND available_at <= now()
                     ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
        RETURNING id, submission_id, attempts`,
      [workerId, String(config.leaseMs)],
    );
    const row = r.rows[0];
    if (!row) return null;
    await c.query(`UPDATE submissions SET status = 'running' WHERE id = $1`, [row.submission_id]);
    return { id: row.id, submissionId: row.submission_id, attempts: row.attempts, workerId };
  });
}

/** Extends the lease. Returns false if we no longer own the task (it was reaped). */
export async function renewLease(t: ClaimedTask): Promise<boolean> {
  const r = await pool.query(
    `UPDATE tasks SET lease_until = now() + ($4 || ' milliseconds')::interval
      WHERE id = $1 AND attempts = $2 AND worker_id = $3 AND state = 'running'`,
    [t.id, t.attempts, t.workerId, String(config.leaseMs)],
  );
  return r.rowCount === 1;
}

/** Writes the verdict exactly once. Returns false if the fence rejected a stale worker. */
export async function finalize(t: ClaimedTask, o: JudgeOutcome): Promise<boolean> {
  const ok = await tx(async (c) => {
    const owned = await c.query(
      `UPDATE tasks SET state = 'done', finished_at = now(), lease_until = NULL
        WHERE id = $1 AND attempts = $2 AND worker_id = $3 AND state = 'running'`,
      [t.id, t.attempts, t.workerId],
    );
    if (owned.rowCount !== 1) return false;
    await c.query('DELETE FROM submission_results WHERE submission_id = $1', [t.submissionId]);
    for (const r of o.results) {
      await c.query(
        `INSERT INTO submission_results
           (submission_id, ord, verdict, cpu_ms, wall_ms, memory_kb, exit_code, signal, reruns, detail)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          t.submissionId,
          r.ord,
          r.verdict,
          r.cpuMs,
          r.wallMs,
          r.memoryKb,
          r.exitCode,
          r.signal,
          r.reruns,
          r.detail,
        ],
      );
    }
    const s = await c.query<{ contest_id: number | null }>(
      `UPDATE submissions SET status = 'done', verdict = $2, time_ms = $3, memory_kb = $4,
              compile_output = $5, meta = meta || $6::jsonb, finished_at = now(),
              verdict_writes = verdict_writes + 1
        WHERE id = $1 AND status NOT IN ('done', 'dead') RETURNING contest_id`,
      [t.submissionId, o.verdict, o.timeMs, o.memoryKb, o.compileOutput, JSON.stringify(o.meta)],
    );
    const contestId = s.rows[0]?.contest_id;
    // NOTIFY is transactional: listeners only hear about verdicts that actually committed.
    if (contestId) await c.query(`SELECT pg_notify('cage_leaderboard', $1)`, [String(contestId)]);
    return s.rowCount === 1;
  });
  if (!ok) await bumpCounter('stale_completions_rejected');
  return ok;
}

/** Infrastructure failure: back off and retry, or dead-letter after MAX_ATTEMPTS. */
export async function retryOrDeadLetter(
  t: ClaimedTask,
  error: string,
): Promise<'queued' | 'dead' | 'stale'> {
  return tx(async (c) => {
    const r = await c.query<{ state: 'queued' | 'dead' }>(
      `UPDATE tasks SET state = CASE WHEN attempts >= $4 THEN 'dead' ELSE 'queued' END,
              worker_id = NULL, lease_until = NULL, last_error = $5,
              available_at = now() + (attempts * 2 || ' seconds')::interval
        WHERE id = $1 AND attempts = $2 AND worker_id = $3 AND state = 'running'
        RETURNING state`,
      [t.id, t.attempts, t.workerId, config.maxAttempts, error.slice(0, 2000)],
    );
    const state = r.rows[0]?.state;
    if (!state) return 'stale';
    await markSubmission(c, t.submissionId, state);
    return state;
  });
}

async function markSubmission(c: Db, submissionId: number, state: 'queued' | 'dead') {
  if (state === 'dead') {
    await c.query(
      `UPDATE submissions SET status = 'dead', verdict = 'IE', finished_at = now(),
              verdict_writes = verdict_writes + 1
        WHERE id = $1 AND status NOT IN ('done', 'dead')`,
      [submissionId],
    );
  } else {
    await c.query(`UPDATE submissions SET status = 'queued' WHERE id = $1 AND status = 'running'`, [
      submissionId,
    ]);
  }
}

/** Requeues tasks whose lease expired (their worker died or hung). */
export async function reap(): Promise<{ requeued: number; dead: number }> {
  return tx(async (c) => {
    const r = await c.query<{ submission_id: number; state: 'queued' | 'dead' }>(
      `UPDATE tasks t SET state = CASE WHEN t.attempts >= $1 THEN 'dead' ELSE 'queued' END,
              worker_id = NULL, lease_until = NULL, last_error = 'lease expired (worker died or hung)'
        WHERE t.id IN (SELECT id FROM tasks WHERE state = 'running' AND lease_until < now()
                        FOR UPDATE SKIP LOCKED)
        RETURNING t.submission_id, t.state`,
      [config.maxAttempts],
    );
    for (const row of r.rows) await markSubmission(c, row.submission_id, row.state);
    const dead = r.rows.filter((x) => x.state === 'dead').length;
    if (r.rows.length) await bumpCounter('reaper_requeued', r.rows.length - dead);
    return { requeued: r.rows.length - dead, dead };
  });
}

export async function queueDepth(db: Db = pool): Promise<number> {
  const r = await db.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM tasks WHERE state = 'queued'`,
  );
  return r.rows[0]?.n ?? 0;
}
