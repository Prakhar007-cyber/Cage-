// Integration: queue reliability on real Postgres + Docker. A worker PROCESS is killed mid-run,
// the reaper requeues its task, the janitor removes its orphaned container, a new worker finishes
// it, and the verdict is written exactly once. Also: idempotency, dead-lettering, lease fencing.
import { spawn } from 'node:child_process';
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate, pool } from '../../src/db';
import { claim, finalize, reap } from '../../src/queue/tasks';
import { Worker } from '../../src/queue/worker';
import { listCageContainers, sweepOrphans } from '../../src/sandbox/janitor';
import { coldProvider } from '../../src/sandbox/sandbox';
import { createProblem } from '../../src/services/problems';
import { createSubmission } from '../../src/services/submissions';

let problemId = 0;
const slow = 'import time\nt=time.time()\nwhile time.time()-t<6: pass\nprint(3)';
const waitFor = async (fn: () => Promise<boolean>, ms: number) => {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn()) return true;
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
};
const status = async (id: number) =>
  (await pool.query('SELECT status, verdict, verdict_writes FROM submissions WHERE id=$1', [id]))
    .rows[0];

beforeAll(async () => {
  await migrate();
  const p = await createProblem({
    slug: `queue-${Date.now()}`,
    title: 'Queue test',
    statement: '',
    timeLimitMs: 3000,
    memoryLimitMb: 64,
    outputLimitKb: 64,
    checker: { mode: 'tokens' },
    testcases: [{ input: '1 2\n', expected: '3\n' }],
  });
  problemId = p.id;
  // Isolate from leftovers of earlier runs: only our tasks should be claimable.
  await pool.query(`UPDATE tasks SET state='dead' WHERE state IN ('queued','running')`);
});

describe('queue reliability', () => {
  it('idempotency key returns the same submission', async () => {
    const key = `k-${Date.now()}`;
    const a = await createSubmission(
      'alice',
      { problemId, language: 'python', source: 'print(3)' },
      key,
    );
    const b = await createSubmission(
      'alice',
      { problemId, language: 'python', source: 'print(3)' },
      key,
    );
    expect(a.created).toBe(true);
    expect(b).toEqual({ id: a.id, created: false });
    const w = new Worker({ provider: coldProvider, log: () => undefined });
    await w.start();
    expect(await waitFor(async () => (await status(a.id)).status === 'done', 60_000)).toBe(true);
    await w.stop();
    expect(await status(a.id)).toMatchObject({ verdict: 'AC', verdict_writes: 1 });
  });

  it('worker crash mid-run: task requeued, orphan removed, verdict written once', async () => {
    const { id } = await createSubmission('bob', { problemId, language: 'python', source: slow });
    const child = spawn(process.execPath, ['--import', 'tsx', 'src/workerMain.ts'], {
      env: {
        ...process.env,
        WORKERS: '1',
        POOL_ENABLED: '0',
        LEASE_MS: '3000',
        REAPER_INTERVAL_MS: '600000',
        JANITOR_INTERVAL_MS: '600000',
      },
      stdio: 'ignore',
    });
    // Wait until the child is actually running our submission inside a container.
    const task = async () =>
      (await pool.query('SELECT id, state FROM tasks WHERE submission_id=$1', [id])).rows[0];
    const runningInContainer = async () => {
      const t = await task();
      return (
        t.state === 'running' && (await listCageContainers()).some((c) => c.task === String(t.id))
      );
    };
    expect(await waitFor(runningInContainer, 60_000)).toBe(true);
    child.kill('SIGKILL'); // crash: no graceful shutdown, container left behind
    await new Promise((r) => setTimeout(r, 3500)); // let the 3 s lease expire
    expect((await reap()).requeued).toBeGreaterThanOrEqual(1);
    expect((await task()).state).toBe('queued');
    expect(await sweepOrphans()).toBeGreaterThanOrEqual(1);
    const tid = String((await task()).id);
    expect((await listCageContainers()).some((c) => c.task === tid)).toBe(false);

    const w = new Worker({ provider: coldProvider, log: () => undefined });
    await w.start();
    expect(await waitFor(async () => (await status(id)).status === 'done', 90_000)).toBe(true);
    await w.stop();
    expect(await status(id)).toMatchObject({ verdict: 'AC', verdict_writes: 1 });
    const attempts = (await pool.query('SELECT attempts FROM tasks WHERE submission_id=$1', [id]))
      .rows[0].attempts;
    expect(attempts).toBe(2);
  });

  it('stale worker cannot overwrite a verdict (lease fencing)', async () => {
    const { id } = await createSubmission('carol', {
      problemId,
      language: 'python',
      source: 'print(3)',
    });
    const stale = (await claim('stale-worker'))!;
    expect(stale.submissionId).toBe(id);
    await pool.query(`UPDATE tasks SET lease_until = now() - interval '1 second' WHERE id=$1`, [
      stale.id,
    ]);
    await reap();
    const fresh = (await claim('fresh-worker'))!;
    const outcome = {
      verdict: 'AC' as const,
      timeMs: 1,
      memoryKb: 1,
      compileOutput: null,
      results: [],
      meta: {
        cpuLimitMs: 1,
        memoryLimitMb: 1,
        machineMultiplier: 1,
        borderlineReruns: 0,
        warmStart: false,
      },
    };
    expect(await finalize(fresh, outcome)).toBe(true);
    expect(await finalize(stale, { ...outcome, verdict: 'WA' })).toBe(false);
    expect(await status(id)).toMatchObject({ verdict: 'AC', verdict_writes: 1 });
  });

  it('dead-letters after max attempts', async () => {
    const { id } = await createSubmission('dave', {
      problemId,
      language: 'python',
      source: 'print(3)',
    });
    await pool.query(`UPDATE tasks SET attempts = 3 WHERE submission_id=$1`, [id]);
    await claim('doomed'); // attempts -> 4 (> MAX_ATTEMPTS)
    await pool.query(
      `UPDATE tasks SET lease_until = now() - interval '1 second' WHERE submission_id=$1`,
      [id],
    );
    expect((await reap()).dead).toBe(1);
    expect(await status(id)).toMatchObject({ status: 'dead', verdict: 'IE', verdict_writes: 1 });
  });
});
