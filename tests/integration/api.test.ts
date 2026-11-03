// Integration: HTTP API end to end — problem + contest CRUD, submit with Idempotency-Key, worker
// judges it, live SSE leaderboard receives the update, error shape, metrics, health.
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { migrate, pool } from '../../src/db';
import { Worker } from '../../src/queue/worker';
import { coldProvider } from '../../src/sandbox/sandbox';

let server: Server;
let base = '';
let app: Awaited<ReturnType<typeof createApp>>;
const json = (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) =>
  fetch(`${base}${path}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-user-id': 'tester', ...headers },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

beforeAll(async () => {
  await migrate();
  await pool.query(`UPDATE tasks SET state='dead' WHERE state IN ('queued','running')`);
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

describe('API', () => {
  it('rejects invalid input with the standard error shape', async () => {
    const r = await json('POST', '/problems', { slug: 'BAD SLUG' });
    expect(r.status).toBe(400);
    const body = await r.json();
    expect(body.error.code).toBe('validation_error');
    expect(Array.isArray(body.error.details)).toBe(true);
    expect((await json('GET', '/nope')).status).toBe(404);
  });

  it('full flow: problem, contest, idempotent submit, judge, SSE leaderboard', async () => {
    const p = await (
      await json('POST', '/problems', {
        slug: `api-${Date.now()}`,
        title: 'Sum',
        timeLimitMs: 1000,
        memoryLimitMb: 64,
        testcases: [
          { input: '2 3\n', expected: '5\n' },
          { input: '4 4\n', expected: '8\n' },
        ],
      })
    ).json();
    expect(p.testcaseCount).toBe(2);
    const contest = await (
      await json('POST', '/contests', {
        title: 'Live',
        startsAt: new Date(Date.now() - 60_000).toISOString(),
        endsAt: new Date(Date.now() + 3600_000).toISOString(),
        problems: [{ problemId: p.id, label: 'A' }],
      })
    ).json();

    // Subscribe to the SSE stream before submitting.
    const events: string[] = [];
    const ctrl = new AbortController();
    const stream = await fetch(`${base}/contests/${contest.id}/leaderboard/stream`, {
      signal: ctrl.signal,
    });
    const reader = stream.body!.getReader();
    const pump = (async () => {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          events.push(new TextDecoder().decode(value));
        }
      } catch {
        /* aborted */
      }
    })();

    const body = {
      problemId: p.id,
      language: 'cpp',
      contestId: contest.id,
      source: '#include <iostream>\nint main(){int a,b;std::cin>>a>>b;std::cout<<a+b;}',
    };
    const key = { 'idempotency-key': `idem-${Date.now()}` };
    const first = await json('POST', '/submissions', body, key);
    const sub = await first.json();
    expect(first.status).toBe(201);
    const replay = await json('POST', '/submissions', body, key); // client retry after a timeout
    expect(replay.status).toBe(200);
    expect((await replay.json()).id).toBe(sub.id);
    const bad = await json('POST', '/submissions', body, { 'idempotency-key': 'has spaces' });
    expect(bad.status).toBe(400);

    const w = new Worker({ provider: coldProvider, log: () => undefined });
    await w.start();
    let s: { status: string; verdict: string; explanation: { summary: string } } | undefined;
    for (let i = 0; i < 120; i++) {
      s = await (await json('GET', `/submissions/${sub.id}`)).json();
      if (s!.status === 'done') break;
      await new Promise((r) => setTimeout(r, 500));
    }
    await w.stop();
    expect(s!.verdict).toBe('AC');
    expect(s!.explanation.summary).toMatch(/Accepted on all 2 tests/);

    await new Promise((r) => setTimeout(r, 1000));
    ctrl.abort();
    await pump;
    const all = events.join('');
    expect(all).toContain('event: leaderboard');
    expect(all).toMatch(/"userId":"tester","solved":1/);

    const board = await (await json('GET', `/contests/${contest.id}/leaderboard`)).json();
    expect(board.rows[0]).toMatchObject({ rank: 1, userId: 'tester', solved: 1 });
  });

  it('serves health and metrics', async () => {
    const h = await (await json('GET', '/health')).json();
    expect(h).toMatchObject({ ok: true, db: true });
    const m = await (await json('GET', '/metrics')).json();
    expect(m).toHaveProperty('queueDepth');
    expect(m).toHaveProperty('queueWaitMs.p50');
    expect(m.verdicts.AC).toBeGreaterThan(0);
  });
});
