/**
 * contests.ts — contest CRUD and the leaderboard query (SQL fetches rows, scoring.ts ranks them).
 */
import { z } from 'zod';
import { pool, tx } from '../db';
import type { Verdict } from '../judge/verdict';
import { computeLeaderboard } from './scoring';

export const contestInput = z
  .object({
    title: z.string().min(1).max(200),
    startsAt: z.coerce.date(),
    endsAt: z.coerce.date(),
    problems: z
      .array(
        z.object({
          problemId: z.number().int().positive(),
          label: z.string().regex(/^[A-Z][0-9]?$/),
        }),
      )
      .min(1)
      .max(26),
  })
  .refine((c) => c.endsAt > c.startsAt, { message: 'endsAt must be after startsAt' });
export type ContestInput = z.infer<typeof contestInput>;

interface ContestRow {
  id: number;
  title: string;
  starts_at: Date;
  ends_at: Date;
}

async function problemsOf(id: number) {
  const r = await pool.query<{ problem_id: number; label: string }>(
    'SELECT problem_id, label FROM contest_problems WHERE contest_id = $1 ORDER BY label',
    [id],
  );
  return r.rows.map((x) => ({ problemId: x.problem_id, label: x.label }));
}

const toApi = (r: ContestRow) => ({
  id: r.id,
  title: r.title,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
});

async function writeProblems(c: import('pg').PoolClient, id: number, input: ContestInput) {
  await c.query('DELETE FROM contest_problems WHERE contest_id = $1', [id]);
  for (const p of input.problems) {
    await c.query(
      'INSERT INTO contest_problems (contest_id, problem_id, label) VALUES ($1,$2,$3)',
      [id, p.problemId, p.label],
    );
  }
}

export async function createContest(input: ContestInput) {
  return tx(async (c) => {
    const r = await c.query<ContestRow>(
      'INSERT INTO contests (title, starts_at, ends_at) VALUES ($1,$2,$3) RETURNING *',
      [input.title, input.startsAt, input.endsAt],
    );
    await writeProblems(c, r.rows[0]!.id, input);
    return { ...toApi(r.rows[0]!), problems: input.problems };
  });
}

export async function updateContest(id: number, input: ContestInput) {
  return tx(async (c) => {
    const r = await c.query<ContestRow>(
      'UPDATE contests SET title=$2, starts_at=$3, ends_at=$4 WHERE id=$1 RETURNING *',
      [id, input.title, input.startsAt, input.endsAt],
    );
    if (!r.rows[0]) return null;
    await writeProblems(c, id, input);
    return { ...toApi(r.rows[0]), problems: input.problems };
  });
}

export async function getContest(id: number) {
  const r = await pool.query<ContestRow>('SELECT * FROM contests WHERE id = $1', [id]);
  return r.rows[0] ? { ...toApi(r.rows[0]), problems: await problemsOf(id) } : null;
}

export async function listContests() {
  const r = await pool.query<ContestRow>('SELECT * FROM contests ORDER BY starts_at DESC');
  return r.rows.map(toApi);
}

export async function deleteContest(id: number): Promise<boolean> {
  const r = await pool.query(
    'DELETE FROM contests c WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM submissions s WHERE s.contest_id = c.id)',
    [id],
  );
  return r.rowCount === 1;
}

export async function leaderboard(contestId: number) {
  const contest = await getContest(contestId);
  if (!contest) return null;
  const subs = await pool.query<{
    user_id: string;
    problem_id: number;
    verdict: Verdict;
    created_at: Date;
  }>(
    `SELECT s.user_id, s.problem_id, s.verdict, s.created_at FROM submissions s
       JOIN contests c ON c.id = s.contest_id
      WHERE s.contest_id = $1 AND s.status IN ('done','dead') AND s.verdict IS NOT NULL
        AND s.created_at BETWEEN c.starts_at AND c.ends_at`,
    [contestId],
  );
  const pending = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM submissions WHERE contest_id = $1 AND status IN ('queued','running')`,
    [contestId],
  );
  return {
    contest,
    pending: pending.rows[0]?.n ?? 0,
    rows: computeLeaderboard(
      new Date(contest.startsAt),
      contest.problems,
      subs.rows.map((s) => ({
        userId: s.user_id,
        problemId: s.problem_id,
        verdict: s.verdict,
        createdAt: s.created_at,
      })),
    ),
    generatedAt: new Date(),
  };
}
