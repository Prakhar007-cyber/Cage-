/**
 * submissions.ts — creating submissions (idempotent, queue-limited) and reading them back with
 * per-testcase results and the plain-English explanation.
 */
import { z } from 'zod';
import { config } from '../config';
import { pool, tx } from '../db';
import { explain, type ExplainInput } from '../judge/explain';
import type { Verdict } from '../judge/verdict';
import { LANGUAGES } from '../languages';
import { AppError } from '../api/http';
import { enqueue, queueDepth } from '../queue/tasks';

export const submitInput = z.object({
  problemId: z.number().int().positive(),
  language: z.enum(Object.keys(LANGUAGES) as [string, ...string[]]),
  source: z
    .string()
    .min(1)
    .max(64 * 1024),
  contestId: z.number().int().positive().optional(),
});
export type SubmitInput = z.infer<typeof submitInput>;

export async function createSubmission(user: string, input: SubmitInput, idempotencyKey?: string) {
  if (idempotencyKey !== undefined && !/^[A-Za-z0-9_.:-]{1,128}$/.test(idempotencyKey)) {
    throw new AppError(400, 'bad_idempotency_key', 'Idempotency-Key must be 1-128 safe characters');
  }
  if (idempotencyKey) {
    const existing = await findByKey(user, idempotencyKey);
    if (existing) return { id: existing, created: false };
  }
  const p = await pool.query('SELECT 1 FROM problems WHERE id = $1', [input.problemId]);
  if (!p.rowCount) throw new AppError(404, 'not_found', 'problem not found');
  if (input.contestId) {
    const c = await pool.query<{ open: boolean }>(
      `SELECT (now() BETWEEN c.starts_at AND c.ends_at) AS open FROM contests c
         JOIN contest_problems cp ON cp.contest_id = c.id AND cp.problem_id = $2 WHERE c.id = $1`,
      [input.contestId, input.problemId],
    );
    if (!c.rows[0]) throw new AppError(404, 'not_found', 'problem is not part of this contest');
    if (!c.rows[0].open) throw new AppError(409, 'contest_closed', 'contest is not running');
  }
  // Global back-pressure: refuse new work rather than let the queue grow without bound.
  if ((await queueDepth()) >= config.queueLimit) {
    throw new AppError(503, 'queue_full', 'judge queue is full, retry later');
  }
  return tx(async (c) => {
    // ON CONFLICT handles two concurrent requests with the same key: exactly one row wins.
    const r = await c.query<{ id: number }>(
      `INSERT INTO submissions (user_id, problem_id, contest_id, language, source, idempotency_key)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING id`,
      [
        user,
        input.problemId,
        input.contestId ?? null,
        input.language,
        input.source,
        idempotencyKey ?? null,
      ],
    );
    const row = r.rows[0];
    if (!row) {
      const id = await findByKey(user, idempotencyKey!, c);
      return { id: id!, created: false };
    }
    await enqueue(c, row.id);
    return { id: row.id, created: true };
  });
}

async function findByKey(
  user: string,
  key: string,
  db: typeof pool | import('pg').PoolClient = pool,
) {
  const r = await db.query<{ id: number }>(
    'SELECT id FROM submissions WHERE user_id = $1 AND idempotency_key = $2',
    [user, key],
  );
  return r.rows[0]?.id;
}

interface SubmissionRow {
  id: number;
  user_id: string;
  problem_id: number;
  contest_id: number | null;
  language: string;
  status: string;
  verdict: Verdict | null;
  time_ms: number | null;
  memory_kb: number | null;
  compile_output: string | null;
  meta: { cpuLimitMs?: number; memoryLimitMb?: number; [k: string]: unknown };
  created_at: Date;
  finished_at: Date | null;
  output_limit_kb: number;
}

const summary = (r: SubmissionRow) => ({
  id: r.id,
  userId: r.user_id,
  problemId: r.problem_id,
  contestId: r.contest_id,
  language: r.language,
  status: r.status,
  verdict: r.verdict,
  timeMs: r.time_ms,
  memoryKb: r.memory_kb,
  createdAt: r.created_at,
  finishedAt: r.finished_at,
});

export async function getSubmission(id: number) {
  const s = await pool.query<SubmissionRow>(
    `SELECT s.*, p.output_limit_kb FROM submissions s JOIN problems p ON p.id = s.problem_id WHERE s.id = $1`,
    [id],
  );
  const row = s.rows[0];
  if (!row) return null;
  const r = await pool.query(
    `SELECT ord, verdict, cpu_ms, wall_ms, memory_kb, exit_code, signal, reruns, detail
       FROM submission_results WHERE submission_id = $1 ORDER BY ord`,
    [id],
  );
  const results: ExplainInput['results'] = r.rows.map((x) => ({
    ord: x.ord,
    verdict: x.verdict,
    cpuMs: x.cpu_ms,
    wallMs: x.wall_ms,
    memoryKb: x.memory_kb,
    exitCode: x.exit_code,
    signal: x.signal,
    reruns: x.reruns,
    detail: x.detail,
  }));
  const done = row.status === 'done' && row.verdict;
  const explanation = done
    ? explain({
        verdict: row.verdict!,
        compileOutput: row.compile_output,
        cpuLimitMs: row.meta.cpuLimitMs ?? 0,
        memoryLimitMb: row.meta.memoryLimitMb ?? 0,
        outputLimitKb: row.output_limit_kb,
        results,
      })
    : null;
  return {
    ...summary(row),
    compileOutput: row.compile_output,
    meta: row.meta,
    results,
    explanation,
  };
}

export async function listSubmissions(f: {
  userId?: string;
  problemId?: number;
  contestId?: number;
  limit: number;
}) {
  const r = await pool.query<SubmissionRow>(
    `SELECT s.*, 0 AS output_limit_kb FROM submissions s
      WHERE ($1::text IS NULL OR s.user_id = $1) AND ($2::bigint IS NULL OR s.problem_id = $2)
        AND ($3::bigint IS NULL OR s.contest_id = $3)
      ORDER BY s.id DESC LIMIT $4`,
    [f.userId ?? null, f.problemId ?? null, f.contestId ?? null, f.limit],
  );
  return r.rows.map(summary);
}
