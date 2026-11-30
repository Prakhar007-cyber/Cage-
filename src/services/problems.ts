/**
 * problems.ts — problem CRUD (with testcases and limits) and loading a problem as a ProblemSpec
 * for the judge. Testcases are stored in Postgres; they are small for this project's scope.
 */
import { z } from 'zod';
import { pool, tx } from '../db';
import { checkerSchema } from '../judge/checkers';
import type { ProblemSpec } from '../judge/judge';
import { LANGUAGES } from '../languages';

const language = z.enum(Object.keys(LANGUAGES) as [string, ...string[]]);
const program = z.object({
  language,
  source: z
    .string()
    .min(1)
    .max(64 * 1024),
});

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
  /** Input generator for the analysers: reads "n maxv seed", prints one valid input. */
  generator: program.extend({ maxN: z.number().int().min(16).max(10_000_000) }).optional(),
  /** Trusted correct solution, used by the counterexample finder and as a complexity baseline. */
  reference: program.optional(),
  difficulty: z.enum(['easy', 'medium', 'hard']).optional(),
  tags: z
    .array(z.string().regex(/^[a-z0-9-]{1,32}$/))
    .max(10)
    .optional(),
  /** Public sample solution, shown on request (refused while the problem is in a running contest). */
  editorial: program.optional(),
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
  generator: ProblemInput['generator'] | null;
  reference: ProblemInput['reference'] | null;
  difficulty: ProblemInput['difficulty'] | null;
  tags: string[];
  editorial: ProblemInput['editorial'] | null;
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
  difficulty: r.difficulty ?? null,
  tags: r.tags ?? [],
  hasEditorial: r.editorial != null,
  // Generator and reference are problem-setter secrets: only report whether they exist.
  analysis: {
    complexity: r.generator != null,
    counterexample: r.generator != null && r.reference != null && r.checker.mode !== 'custom',
    maxN: r.generator?.maxN ?? null,
  },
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
      `INSERT INTO problems (slug, title, statement, time_limit_ms, memory_limit_mb, output_limit_kb,
                             checker, generator, reference, difficulty, tags, editorial)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [
        p.slug,
        p.title,
        p.statement,
        p.timeLimitMs,
        p.memoryLimitMb,
        p.outputLimitKb,
        p.checker,
        p.generator ?? null,
        p.reference ?? null,
        p.difficulty ?? null,
        p.tags ?? [],
        p.editorial ?? null,
      ],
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
              output_limit_kb=$7, checker=$8, generator=$9, reference=$10, difficulty=$11,
              tags=$12, editorial=$13 WHERE id=$1 RETURNING *`,
      [
        id,
        p.slug,
        p.title,
        p.statement,
        p.timeLimitMs,
        p.memoryLimitMb,
        p.outputLimitKb,
        p.checker,
        p.generator ?? null,
        p.reference ?? null,
        p.difficulty ?? null,
        p.tags ?? [],
        p.editorial ?? null,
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

/** Generator + reference for the analysers. Never returned by the API. */
export async function loadAnalysisPrograms(id: number) {
  const r = await pool.query<Pick<ProblemRow, 'generator' | 'reference'>>(
    'SELECT generator, reference FROM problems WHERE id = $1',
    [id],
  );
  const row = r.rows[0];
  return row ? { generator: row.generator ?? null, reference: row.reference ?? null } : null;
}

/**
 * The public editorial of a problem. 'contest' when the problem belongs to a running contest:
 * an editorial during a contest would simply hand out the answer.
 */
export async function getEditorial(id: number) {
  const r = await pool.query<{ editorial: ProblemInput['editorial'] | null; in_contest: boolean }>(
    `SELECT p.editorial,
            EXISTS (SELECT 1 FROM contest_problems cp JOIN contests c ON c.id = cp.contest_id
                     WHERE cp.problem_id = p.id AND c.starts_at <= now() AND c.ends_at > now())
              AS in_contest
       FROM problems p WHERE p.id = $1`,
    [id],
  );
  const row = r.rows[0];
  if (!row?.editorial) return null;
  return row.in_contest ? 'contest' : row.editorial;
}
