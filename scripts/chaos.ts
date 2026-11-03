/**
 * chaos.ts — `npm run chaos`: random failure injection under load.
 *
 * Starts several worker PROCESSES, submits a mixed batch (AC / WA / TLE, C++ and Python), then
 * keeps randomly SIGKILLing worker processes (and respawning them) and `docker kill`ing sandbox
 * containers until every submission is terminal. Then it verifies:
 *   - every submission reached a terminal state (done or dead),
 *   - every verdict was written EXACTLY once (submissions.verdict_writes = 1),
 *   - every 'done' verdict is the correct one for its program.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { ROOT_DIR } from '../src/config';
import { migrate, pool } from '../src/db';
import { docker } from '../src/sandbox/docker';
import { listCageContainers, sweepOrphans } from '../src/sandbox/janitor';
import { createProblem } from '../src/services/problems';
import { createSubmission } from '../src/services/submissions';

const PROCS = 3;
const SUBMISSIONS = Number(process.env.CHAOS_SUBMISSIONS ?? 60);
const programs = [
  { language: 'python', expect: 'AC', source: 'a,b=map(int,input().split())\nprint(a+b)' },
  {
    language: 'cpp',
    expect: 'AC',
    source: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}',
  },
  { language: 'python', expect: 'WA', source: 'print(0)' },
  { language: 'cpp', expect: 'TLE', source: 'int main(){volatile long x=0;for(;;)x++;}' },
];
const rand = (n: number) => Math.floor(Math.random() * n);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function spawnWorker(): ChildProcess {
  return spawn(process.execPath, ['--import', 'tsx', 'src/workerMain.ts'], {
    cwd: ROOT_DIR,
    stdio: 'ignore',
    env: {
      ...process.env,
      WORKERS: '2',
      LEASE_MS: '4000',
      REAPER_INTERVAL_MS: '1000',
      JANITOR_INTERVAL_MS: '3000',
      MAX_ATTEMPTS: '5',
      POOL_ENABLED: '1',
      POOL_MIN: '1',
      POOL_MAX: '2',
    },
  });
}

await migrate();
const p = await createProblem({
  slug: `chaos-${Date.now()}`,
  title: 'chaos',
  statement: '',
  timeLimitMs: 500,
  memoryLimitMb: 64,
  outputLimitKb: 64,
  checker: { mode: 'tokens' },
  testcases: [
    { input: '1 2\n', expected: '3\n' },
    { input: '5 5\n', expected: '10\n' },
  ],
});
const subs: Array<{ id: number; expect: string }> = [];
for (let i = 0; i < SUBMISSIONS; i++) {
  const prog = programs[i % programs.length]!;
  const { id } = await createSubmission(`chaos${i % 5}`, {
    problemId: p.id,
    language: prog.language,
    source: prog.source,
  });
  subs.push({ id, expect: prog.expect });
}
const ids = subs.map((s) => s.id);
console.log(`submitted ${SUBMISSIONS} submissions; starting ${PROCS} worker processes`);

const workers: ChildProcess[] = Array.from({ length: PROCS }, spawnWorker);
const stats = { workerKills: 0, containerKills: 0 };
const started = Date.now();
for (;;) {
  const r = await pool.query<{ n: number }>(
    `SELECT count(*)::int AS n FROM submissions WHERE id = ANY($1) AND status IN ('done','dead')`,
    [ids],
  );
  const done = r.rows[0]!.n;
  if (done === ids.length) break;
  if (Date.now() - started > 20 * 60_000)
    throw new Error('chaos run did not converge in 20 minutes');
  await sleep(1500 + rand(2500));
  if (Math.random() < 0.5) {
    const i = rand(workers.length);
    workers[i]!.kill('SIGKILL');
    stats.workerKills++;
    await sleep(500);
    workers[i] = spawnWorker();
  } else {
    const victims = (await listCageContainers()).filter(
      (c) => c.role === 'sandbox' || c.role === 'pool' || c.role === 'checker',
    );
    const v = victims[rand(victims.length)];
    if (v) {
      await docker(['kill', v.id]);
      stats.containerKills++;
    }
  }
  console.log(
    `  t=${Math.round((Date.now() - started) / 1000)}s terminal ${done}/${ids.length} (worker kills ${stats.workerKills}, container kills ${stats.containerKills})`,
  );
}

for (const w of workers) w.kill('SIGTERM');
await sleep(3000);
const swept = await sweepOrphans(Math.floor(Date.now() / 1000) + 10_000);
const rows = await pool.query<{
  id: number;
  status: string;
  verdict: string;
  verdict_writes: number;
}>('SELECT id, status, verdict, verdict_writes FROM submissions WHERE id = ANY($1)', [ids]);
const attempts = await pool.query<{ total: number; max: number }>(
  'SELECT sum(attempts)::int AS total, max(attempts)::int AS max FROM tasks WHERE submission_id = ANY($1)',
  [ids],
);
const counters = await pool.query<{ name: string; value: number }>(
  'SELECT name, value FROM counters',
);
const expect = new Map(subs.map((s) => [s.id, s.expect]));
const done = rows.rows.filter((r) => r.status === 'done');
const wrong = done.filter((r) => r.verdict !== expect.get(r.id));
const report = {
  submissions: ids.length,
  seconds: Math.round((Date.now() - started) / 1000),
  ...stats,
  terminal: rows.rows.filter((r) => r.status === 'done' || r.status === 'dead').length,
  done: done.length,
  deadLettered: rows.rows.filter((r) => r.status === 'dead').length,
  verdictWrittenExactlyOnce: rows.rows.every((r) => r.verdict_writes === 1),
  wrongVerdicts: wrong.map((r) => ({ id: r.id, got: r.verdict, expected: expect.get(r.id) })),
  taskAttempts: attempts.rows[0],
  counters: Object.fromEntries(counters.rows.map((c) => [c.name, Number(c.value)])),
  leftoverContainersRemoved: swept,
};
console.log(JSON.stringify(report, null, 2));
await pool.end();
const ok = report.terminal === ids.length && report.verdictWrittenExactlyOnce && wrong.length === 0;
console.log(ok ? 'CHAOS PASS' : 'CHAOS FAIL');
process.exit(ok ? 0 : 1);
