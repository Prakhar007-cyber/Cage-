// Integration: the dashboard is served, its proof data is parsed from the generated docs, attack
// names cannot be used for path traversal, and one real attack runs contained via the endpoint.
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';
import { createContest } from '../../src/services/contests';
import { createProblem } from '../../src/services/problems';

let server: Server;
let base = '';
let app: Awaited<ReturnType<typeof createApp>>;

beforeAll(async () => {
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

describe('dashboard', () => {
  it('redirects / and serves the page', async () => {
    const r = await fetch(`${base}/`, { redirect: 'manual' });
    expect(r.headers.get('location')).toBe('/dashboard/');
    const page = await fetch(`${base}/dashboard/`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<title>Cage Dashboard</title>');
  });

  it('lists every supported language for the language picker', async () => {
    const langs = await (await fetch(`${base}/languages`)).json();
    expect(langs.map((l: { id: string }) => l.id).sort()).toEqual(
      ['cpp', 'csharp', 'go', 'java', 'javascript', 'python', 'rust'].sort(),
    );
    expect(langs.find((l: { id: string }) => l.id === 'java').sourceFile).toBe('Main.java');
  });

  it('serves an editorial, but not while the problem is in a running contest', async () => {
    const p = await createProblem({
      slug: `editorial-${Date.now()}`,
      title: 'Editorial test',
      statement: '',
      timeLimitMs: 1000,
      memoryLimitMb: 64,
      outputLimitKb: 64,
      checker: { mode: 'tokens' },
      testcases: [{ input: '1\n', expected: '1\n' }],
      difficulty: 'easy',
      tags: ['test'],
      editorial: { language: 'python', source: 'print(input())' },
    });
    const ok = await fetch(`${base}/problems/${p.id}/editorial`);
    expect(ok.status).toBe(200);
    expect((await ok.json()).source).toBe('print(input())');
    const now = Date.now();
    await createContest({
      title: 'Editorial guard',
      startsAt: new Date(now - 60_000),
      endsAt: new Date(now + 60_000),
      problems: [{ problemId: p.id, label: 'A' }],
    });
    const hidden = await fetch(`${base}/problems/${p.id}/editorial`);
    expect(hidden.status).toBe(403);
    expect((await hidden.json()).error.code).toBe('contest_running');
  });

  it('reads measured results and the ablation matrix from the docs', async () => {
    const p = await (await fetch(`${base}/dashboard/api/proof`)).json();
    expect(p.attacks.length).toBeGreaterThan(30);
    expect(p.measured.find((r: string[]) => r[0] === 'Attack suite')).toBeTruthy();
    expect(p.ablation.rows.map((r: string[]) => r[0])).toContain('seccomp');
  });

  it('only serves attacks listed in the manifest', async () => {
    const bad = await fetch(`${base}/dashboard/api/attacks/..%2F..%2Fpackage.json`);
    expect(bad.status).toBe(404);
    const ok = await (await fetch(`${base}/dashboard/api/attacks/read_shadow`)).json();
    expect(ok.source).toContain('/etc/shadow');
  });

  it('runs one attack inside the sandbox and reports it contained', async () => {
    const r = await fetch(`${base}/dashboard/api/attacks/read_shadow/run`, { method: 'POST' });
    const row = await r.json();
    expect(row).toMatchObject({ actual: 'BLOCKED', escaped: false, pass: true, hostHealthy: true });
  }, 60_000);
});
