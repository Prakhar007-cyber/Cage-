// Integration: the dashboard is served, its proof data is parsed from the generated docs, attack
// names cannot be used for path traversal, and one real attack runs contained via the endpoint.
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../../src/api/app';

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
