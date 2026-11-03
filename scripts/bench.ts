/**
 * bench.ts — `npm run bench`: measures, never estimates. Writes raw numbers + machine specs to
 * docs/benchmarks.md.
 *   1. cold vs warm container start (time until the first trivial run returns)
 *   2. C++ compile time (hello world)
 *   3. throughput with 1, 2, 4 workers + queue wait p50/p99 (real Postgres queue)
 *   4. one full attack-suite pass (the unit of work `cage ablate` repeats 12 times)
 * Run on an otherwise idle machine; other queued work would be mixed into the numbers.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { config, ROOT_DIR } from '../src/config';
import { migrate, pool } from '../src/db';
import { getLanguage } from '../src/languages';
import { Worker } from '../src/queue/worker';
import { docker } from '../src/sandbox/docker';
import { WarmPool } from '../src/sandbox/pool';
import { destroyContainer, execBatch, startContainer } from '../src/sandbox/sandbox';
import { runAttackSuite } from '../src/security/attacks';
import { createProblem } from '../src/services/problems';
import { createSubmission } from '../src/services/submissions';

const pct = (xs: number[], p: number) => {
  const s = [...xs].sort((a, b) => a - b);
  return Math.round(s[Math.min(s.length - 1, Math.floor((p / 100) * s.length))] ?? 0);
};
const trivial = {
  stopOnFailure: true,
  runs: [
    {
      id: 'x',
      cmd: ['python3', '-c', 'print(1)'],
      stdin: '',
      cpuKillS: 2,
      wallLimitS: 5,
      outputLimitBytes: 100,
    },
  ],
};
const out: Record<string, unknown> = {};

async function startLatency(n: number) {
  const py = getLanguage('python');
  const cold: number[] = [];
  for (let i = 0; i < n; i++) {
    const t = performance.now();
    const c = await startContainer(py, { memoryMb: 128 });
    await execBatch(c, trivial);
    cold.push(performance.now() - t);
    await destroyContainer(c);
  }
  const warmPool = new WarmPool(1, 1, ['python']);
  await warmPool.warmUp();
  const warm: number[] = [];
  for (let i = 0; i < n; i++) {
    while (!warmPool.size().python) await new Promise((r) => setTimeout(r, 100)); // wait for refill
    const t = performance.now();
    const c = await warmPool.acquire(py, { memoryMb: 128 });
    await execBatch(c, trivial);
    warm.push(performance.now() - t);
    await warmPool.release(c);
  }
  await warmPool.drain();
  return {
    n,
    coldMs: { p50: pct(cold, 50), p95: pct(cold, 95), raw: cold.map(Math.round) },
    warmMs: { p50: pct(warm, 50), p95: pct(warm, 95), raw: warm.map(Math.round) },
  };
}

async function compileTime(n: number) {
  const c = await startContainer(getLanguage('cpp'), { memoryMb: 768 });
  const res = await execBatch(c, {
    files: {
      'main.cpp': '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}',
    },
    stopOnFailure: true,
    runs: Array.from({ length: n }, (_, i) => ({
      id: String(i),
      cmd: ['g++', '-std=c++17', '-O2', '-o', 'main', 'main.cpp'],
      stdin: '',
      cpuKillS: 30,
      wallLimitS: 60,
      outputLimitBytes: 65536,
    })),
  });
  await destroyContainer(c);
  return {
    n,
    cpuMs: {
      p50: pct(
        res.map((r) => r.cpuMs),
        50,
      ),
    },
    wallMs: {
      p50: pct(
        res.map((r) => r.wallMs),
        50,
      ),
    },
  };
}

async function throughput(workers: number, submissions: number, problemId: number) {
  const ids: number[] = [];
  const sources = {
    python: 'a,b=map(int,input().split())\nprint(a+b)',
    cpp: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b;}',
  };
  const warm = new WarmPool(workers, workers * 2, ['python', 'cpp']);
  await warm.warmUp();
  const ws = Array.from(
    { length: workers },
    () => new Worker({ provider: warm, log: () => undefined, pollMs: 50 }),
  );
  const t = performance.now();
  for (let i = 0; i < submissions; i++) {
    const language = i % 2 ? 'cpp' : 'python';
    ids.push(
      (await createSubmission('bench', { problemId, language, source: sources[language] })).id,
    );
  }
  for (const w of ws) await w.start();
  for (;;) {
    const r = await pool.query<{ n: number }>(
      `SELECT count(*)::int AS n FROM submissions WHERE id = ANY($1) AND status IN ('done','dead')`,
      [ids],
    );
    if (r.rows[0]!.n === ids.length) break;
    await new Promise((res) => setTimeout(res, 100));
  }
  const seconds = (performance.now() - t) / 1000;
  await Promise.all(ws.map((w) => w.stop()));
  await warm.drain();
  const q = await pool.query<{ wait: number; run: number; verdict: string }>(
    `SELECT extract(epoch FROM t.started_at - t.created_at) * 1000 AS wait,
            extract(epoch FROM t.finished_at - t.started_at) * 1000 AS run, s.verdict
       FROM tasks t JOIN submissions s ON s.id = t.submission_id WHERE s.id = ANY($1)`,
    [ids],
  );
  const wait = q.rows.map((r) => Number(r.wait));
  const run = q.rows.map((r) => Number(r.run));
  return {
    workers,
    submissions,
    seconds: Number(seconds.toFixed(1)),
    perSecond: Number((submissions / seconds).toFixed(2)),
    queueWaitMs: { p50: pct(wait, 50), p99: pct(wait, 99) },
    runMs: { p50: pct(run, 50), p99: pct(run, 99) },
    allAccepted: q.rows.every((r) => r.verdict === 'AC'),
  };
}

await migrate();
const dv = await docker([
  'version',
  '--format',
  '{{.Server.Version}} ({{.Server.Os}}/{{.Server.Arch}})',
]);
const di = await docker([
  'info',
  '--format',
  '{{.OperatingSystem}}, kernel {{.KernelVersion}}, {{.NCPU}} CPUs, {{.MemTotal}} bytes, cgroup v{{.CgroupVersion}}',
]);
out.machine = {
  hostCpu: os.cpus()[0]?.model,
  hostCpus: os.cpus().length,
  hostMemGb: Math.round(os.totalmem() / 2 ** 30),
  hostOs: `${os.type()} ${os.release()}`,
  platform: config.platform,
  node: process.version,
  docker: dv.stdout.trim(),
  dockerVm: di.stdout.trim(),
};
console.log('machine', out.machine);
out.startLatency = await startLatency(15);
console.log('start latency', out.startLatency);
out.compile = await compileTime(5);
console.log('compile', out.compile);
const p = await createProblem({
  slug: `bench-${Date.now()}`,
  title: 'bench A+B',
  statement: '',
  timeLimitMs: 1000,
  memoryLimitMb: 64,
  outputLimitKb: 64,
  checker: { mode: 'tokens' },
  testcases: Array.from({ length: 5 }, (_, i) => ({
    input: `${i} ${i}\n`,
    expected: `${2 * i}\n`,
  })),
});
out.throughput = [];
for (const w of [1, 2, 4]) {
  const r = await throughput(w, 40, p.id);
  (out.throughput as unknown[]).push(r);
  console.log('throughput', r);
}
const t = performance.now();
const suite = await runAttackSuite({});
out.attackSuitePass = {
  attacks: suite.length,
  contained: suite.filter((r) => r.pass).length,
  seconds: Math.round((performance.now() - t) / 1000),
  concurrency: 3,
};
console.log('attack suite pass', out.attackSuitePass);

const md = [
  '# Benchmarks (generated by `npm run bench`)',
  '',
  `Measured ${new Date().toISOString()}. Raw output below; nothing is estimated. Numbers are from ONE machine`,
  'running Docker Desktop (a Linux VM), so absolute values will differ elsewhere; ratios are the interesting part.',
  '',
  '```json',
  JSON.stringify(out, null, 2),
  '```',
  '',
];
fs.writeFileSync(path.join(ROOT_DIR, 'docs', 'benchmarks.md'), md.join('\n'));
console.log('written docs/benchmarks.md');
await pool.end();
