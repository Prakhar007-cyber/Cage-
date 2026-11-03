/**
 * problems.ts — problem CRUD (with testcases and limits) and loading a problem as a ProblemSpec
 * for the judge. Testcases are stored in Postgres; they are small for this project's scope.
 */
import { z } from 'zod';
import { pool, tx } from '../db';
import { checkerSchema } from '../judge/checkers';
import type { ProblemSpec } from '../judge/judge';

export const problemInput = z.object({
  slug: z.string().regex(/^[a-z0-9-]{2,64}$/),
  title: z.string().min(1).max(200),
  statement: z.string().max(100_000).default(''),
  timeLimitMs: z.number().int().min(100).max(20_000),
  memoryLimitMb: z.number().int().min(16).max(1024),
  outputLimitKb: z.number().int().min(1).max(16_384).default(1024),
  checker: checkerSchema.default({ mode: 'tokens' }),
  testcases: z
    .array(z.object({ input: z.string().max(4_000_000), expected: z.string().max(4_000_000) }))
    .min(1)
    .max(200),
});
export type ProblemInput = z.infer<typeof problemInput>;

interface ProblemRow {
  id: number;
  slug: string;
  title: string;
  statement: string;
  time_limit_ms: number;
  memory_limit_mb: number;
  output_limit_kb: number;
  checker: ProblemInput['checker'];
  created_at: Date;
}

const toApi = (r: ProblemRow) => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  statement: r.statement,
  timeLimitMs: r.time_limit_ms,
  memoryLimitMb: r.memory_limit_mb,
  outputLimitKb: r.output_limit_kb,
  checkerMode: r.checker.mode,
  createdAt: r.created_at,
});

async function writeTestcases(c: import('pg').PoolClient, id: number, p: ProblemInput) {
  await c.query('DELETE FROM testcases WHERE problem_id = $1', [id]);
  for (const [i, t] of p.testcases.entries()) {
    await c.query(
      'INSERT INTO testcases (problem_id, ord, input, expected_output) VALUES ($1,$2,$3,$4)',
      [id, i + 1, t.input, t.expected],
    );
  }
}

export async function createProblem(p: ProblemInput) {
  return tx(async (c) => {
    const r = await c.query<ProblemRow>(
      `INSERT INTO problems (slug, title, statement, time_limit_ms, memory_limit_mb, output_limit_kb, checker)
       VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [p.slug, p.title, p.statement, p.timeLimitMs, p.memoryLimitMb, p.outputLimitKb, p.checker],
    );
    const row = r.rows[0]!;
    await writeTestcases(c, row.id, p);
    return { ...toApi(row), testcaseCount: p.testcases.length };
  });
}

export async function updateProblem(id: number, p: ProblemInput) {
  return tx(async (c) => {
    const r = await c.query<ProblemRow>(
      `UPDATE problems SET slug=$2, title=$3, statement=$4, time_limit_ms=$5, memory_limit_mb=$6,
              output_limit_kb=$7, checker=$8 WHERE id=$1 RETURNING *`,
      [
        id,
        p.slug,
        p.title,
        p.statement,
        p.timeLimitMs,
        p.memoryLimitMb,
        p.outputLimitKb,
        p.checker,
      ],
    );
    const row = r.rows[0];
    if (!row) return null;
    await writeTestcases(c, id, p);
    return { ...toApi(row), testcaseCount: p.testcases.length };
  });
}

export async function getProblem(id: number) {
  const r = await pool.query<ProblemRow & { testcase_count: number }>(
    `SELECT p.*, (SELECT count(*)::int FROM testcases t WHERE t.problem_id = p.id) AS testcase_count
       FROM problems p WHERE p.id = $1`,
    [id],
  );
  const row = r.rows[0];
  return row ? { ...toApi(row), testcaseCount: row.testcase_count } : null;
}

export async function listProblems() {
  const r = await pool.query<ProblemRow>('SELECT * FROM problems ORDER BY id');
  return r.rows.map(toApi);
}

export async function deleteProblem(id: number): Promise<boolean> {
  const r = await pool.query(
    'DELETE FROM problems p WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.problem_id = p.id)',
    [id],
  );
  return r.rowCount === 1;
}

/** Everything the judge needs, with hidden testcases. Never returned by the API. */
export async function loadProblemSpec(id: number): Promise<ProblemSpec | null> {
  const p = await pool.query<ProblemRow>('SELECT * FROM problems WHERE id = $1', [id]);
  const row = p.rows[0];
  if (!row) return null;
  const t = await pool.query<{ ord: number; input: string; expected_output: string }>(
    'SELECT ord, input, expected_output FROM testcases WHERE problem_id = $1 ORDER BY ord',
    [id],
  );
  return {
    timeLimitMs: row.time_limit_ms,
    memoryLimitMb: row.memory_limit_mb,
    outputLimitKb: row.output_limit_kb,
    checker: checkerSchema.parse(row.checker),
    testcases: t.rows.map((x) => ({ ord: x.ord, input: x.input, expected: x.expected_output })),
  };
}
