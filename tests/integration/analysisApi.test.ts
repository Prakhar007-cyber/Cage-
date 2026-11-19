// Integration (Postgres + Docker): the analyses HTTP API and queue — request guards (not judged,
// contest running), dedupe of repeated requests, lease fencing after a reap, and one full
// counterexample job processed by the worker code path and read back over HTTP.
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { analysisDemo } from '../../src/cli/seedAnalysis';
import { migrate, pool } from '../../src/db';
import {
  claimAnalysis,
  finishAnalysis,
  reapAnalyses,
  type ClaimedAnalysis,
} from '../../src/queue/analyses';
import { processAnalysis } from '../../src/queue/analysisJob';
import { coldProvider } from '../../src/sandbox/sandbox';
import { createContest } from '../../src/services/contests';
import { createProblem } from '../../src/services/problems';
import { KADANE_ZERO_BUG } from '../fixtures/analysisSamples';

let server: Server;
let base = '';
let app: Awaited<ReturnType<typeof createApp>>;
let problemId = 0;
const post = (path: string, body: unknown) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-user-id': 'analysis-test' },
    body: JSON.stringify(body),
  });

/** Inserts an already-judged submission directly (judging itself is covered elsewhere). */
async function judged(status = 'done', contestId: number | null = null): Promise<number> {
  const r = await pool.query<{ id: number }>(
    `INSERT INTO submissions (user_id, problem_id, contest_id, language, source, status, verdict)
     VALUES ('analysis-test', $1, $2, 'python', $3, $4, CASE WHEN $4 = 'done' THEN 'AC' END)
     RETURNING id`,
    [problemId, contestId, KADANE_ZERO_BUG, status],
  );
  return Number(r.rows[0]!.id);
}

/** Claims until it gets this submission's analysis (other queued analyses are failed first). */
async function claimMine(worker: string): Promise<ClaimedAnalysis> {
  const a = await claimAnalysis(worker);
  if (!a) throw new Error('nothing to claim');
  return a;
}

beforeAll(async () => {
  await migrate();
  // Isolation from a dev server sharing this database: nothing else may be claimable.
  await pool.query(`UPDATE analyses SET state = 'failed' WHERE state IN ('queued', 'running')`);
  const demo = analysisDemo.find((p) => p.slug === 'max-subarray')!;
  problemId = (await createProblem({ ...demo, slug: `maxsub-${Date.now()}` })).id;
  app = await createApp();
  await new Promise<void>((r) => {
    server = app.listen(0, () => r());
  });
  const addr = server.address();
  base = `http://127.0.0.1:${typeof addr === 'object' && addr ? addr.port : 0}`;
});
afterAll(async () => {
  await app.hub.stop();
  server.close();
});

describe('analyses API', () => {
  it('refuses unjudged submissions and running-contest counterexamples', async () => {
    const queued = await judged('queued');
    expect((await post(`/submissions/${queued}/analyses`, { kind: 'complexity' })).status).toBe(
      409,
    );
    const now = Date.now();
    const c = await createContest({
      title: 'Analysis guard',
      startsAt: new Date(now - 60_000),
      endsAt: new Date(now + 60_000), // ends soon: keeps dev-database contest lists clean
      problems: [{ problemId, label: 'A' }],
    });
    const inContest = await judged('done', c.id);
    const r = await post(`/submissions/${inContest}/analyses`, { kind: 'counterexample' });
    expect(r.status).toBe(403);
    expect((await r.json()).error.code).toBe('contest_running');
    expect((await post(`/submissions/${inContest}/analyses`, { kind: 'complexity' })).status).toBe(
      202,
    );
    await pool.query(`UPDATE analyses SET state = 'failed' WHERE state = 'queued'`);
  });

  it('dedupes requests and fences a reaped worker', async () => {
    const id = await judged();
    const first = await (
      await post(`/submissions/${id}/analyses`, { kind: 'counterexample' })
    ).json();
    const again = await post(`/submissions/${id}/analyses`, { kind: 'counterexample' });
    expect(again.status).toBe(200);
    expect((await again.json()).id).toBe(first.id);

    const zombie = await claimMine('zombie');
    await pool.query(
      `UPDATE analyses SET lease_until = now() - interval '1 second' WHERE id = $1`,
      [zombie.id],
    );
    expect(await reapAnalyses()).toBe(1);
    const fresh = await claimMine('fresh');
    expect(fresh.attempts).toBe(2);
    expect(await finishAnalysis(zombie, { stale: true })).toBe(false); // fenced
    expect(await finishAnalysis(fresh, { ok: true })).toBe(true);
  });

  it('runs a counterexample job end to end and serves the result', async () => {
    const id = await judged();
    const { id: analysisId } = await (
      await post(`/submissions/${id}/analyses`, { kind: 'counterexample' })
    ).json();
    const a = await claimMine('worker-test');
    expect(a.id).toBe(analysisId);
    await processAnalysis(a, {
      provider: coldProvider,
      machineMultiplier: 1,
      log: () => undefined,
    });
    const got = await (await fetch(`${base}/analyses/${analysisId}`)).json();
    expect(got.state).toBe('done');
    expect(got.result.found).toBe(true);
    expect(got.result.failure).toMatchObject({ kind: 'WA', n: 1 });
    const list = await (await fetch(`${base}/submissions/${id}/analyses`)).json();
    expect(list).toHaveLength(1);
  }, 180_000);
});
