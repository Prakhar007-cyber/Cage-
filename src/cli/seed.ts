/**
 * seed.ts — demo data for `cage seed`: an A+B problem, a float-checker problem, a problem
 * designed for timing-stability experiments, two analyser demo problems (seedAnalysis.ts) and a
 * running contest. Idempotent: problems by slug, the contest only if none is running.
 */
import { pool } from '../db';
import { createContest } from '../services/contests';
import { createProblem, type ProblemInput } from '../services/problems';
import { analysisDemo } from './seedAnalysis';

const rnd = (n: number) => Math.floor(Math.random() * n);

const demo: ProblemInput[] = [
  {
    slug: 'sum',
    title: 'A + B',
    statement: 'Read two integers, print their sum.',
    timeLimitMs: 1000,
    memoryLimitMb: 64,
    outputLimitKb: 64,
    checker: { mode: 'tokens' },
    testcases: Array.from({ length: 6 }, (_, i) => {
      const a = i === 5 ? 1e9 : rnd(1000) - 500;
      const b = i === 5 ? 1e9 : rnd(1000) - 500;
      return { input: `${a} ${b}\n`, expected: `${a + b}\n` };
    }),
  },
  {
    slug: 'average',
    title: 'Average',
    statement: 'Read n then n integers; print their average (absolute/relative error 1e-6).',
    timeLimitMs: 1000,
    memoryLimitMb: 64,
    outputLimitKb: 64,
    checker: { mode: 'float', epsilon: 1e-6 },
    testcases: [
      { input: '3\n1 2 4\n', expected: '2.3333333333\n' },
      { input: '2\n-1 2\n', expected: '0.5\n' },
    ],
  },
  {
    slug: 'spin',
    title: 'Spin (timing experiments)',
    statement:
      'Read n, run a fixed busy loop of n iterations, print "done". Used by `cage stability`.',
    timeLimitMs: 1000,
    memoryLimitMb: 64,
    outputLimitKb: 64,
    checker: { mode: 'tokens' },
    testcases: [{ input: '0\n', expected: 'done\n' }],
  },
];

export async function seed(): Promise<void> {
  const ids: Record<string, number> = {};
  for (const p of [...demo, ...analysisDemo]) {
    const existing = await pool.query<{ id: number }>('SELECT id FROM problems WHERE slug = $1', [
      p.slug,
    ]);
    ids[p.slug] = existing.rows[0]?.id ?? (await createProblem(p)).id;
    console.log(`problem ${p.slug} -> id ${ids[p.slug]}`);
  }
  const now = Date.now();
  const running = await pool.query<{ id: number }>(
    `SELECT id FROM contests WHERE title = 'Demo contest' AND starts_at <= now() AND ends_at > now()`,
  );
  if (running.rows[0]) {
    console.log(`contest "Demo contest" already running -> id ${running.rows[0].id}`);
    return;
  }
  const c = await createContest({
    title: 'Demo contest',
    startsAt: new Date(now - 60_000),
    endsAt: new Date(now + 24 * 3600_000),
    problems: [
      { problemId: ids.sum!, label: 'A' },
      { problemId: ids.average!, label: 'B' },
    ],
  });
  console.log(`contest "${c.title}" -> id ${c.id} (running for 24 h)`);
}
