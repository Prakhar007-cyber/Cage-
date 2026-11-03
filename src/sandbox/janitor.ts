/**
 * janitor.ts — removes orphaned sandbox containers.
 *
 * Every Cage container carries labels: cage=1, cage.task=<task id|none>, cage.expires=<unix s>.
 * A container is an orphan when (a) it is past its expiry, (b) it is no longer running, or
 * (c) its task is no longer 'running' in the database (the worker that owned it crashed and the
 * task was reaped or finished elsewhere). Orphans are force-removed and counted for /metrics.
 */
import { bumpCounter, pool } from '../db';
import { docker } from './docker';

interface Listed {
  id: string;
  task: string;
  expires: number;
  state: string;
  role: string;
}

export async function listCageContainers(): Promise<Listed[]> {
  const r = await docker([
    'ps',
    '-a',
    '--filter',
    'label=cage=1',
    '--format',
    '{{.ID}}\t{{.Label "cage.task"}}\t{{.Label "cage.expires"}}\t{{.State}}\t{{.Label "cage.role"}}',
  ]);
  if (r.code !== 0) throw new Error(`docker ps failed: ${r.stderr}`);
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id = '', task = 'none', expires = '0', state = '', role = ''] = line.split('\t');
      return { id, task, expires: Number(expires), state, role };
    });
}

export async function sweepOrphans(nowS = Math.floor(Date.now() / 1000)): Promise<number> {
  const containers = await listCageContainers();
  const taskIds = [
    ...new Set(containers.map((c) => Number(c.task)).filter((n) => Number.isInteger(n) && n > 0)),
  ];
  const running = new Set<number>();
  if (taskIds.length) {
    const r = await pool.query<{ id: number }>(
      `SELECT id FROM tasks WHERE id = ANY($1::bigint[]) AND state = 'running'`,
      [taskIds],
    );
    for (const row of r.rows) running.add(row.id);
  }
  const orphans = containers.filter((c) => {
    if (c.expires > 0 && c.expires < nowS) return true;
    if (c.state !== 'running' && c.state !== 'created') return true;
    const task = Number(c.task);
    return Number.isInteger(task) && task > 0 && !running.has(task);
  });
  if (orphans.length === 0) return 0;
  await docker(['rm', '-f', ...orphans.map((o) => o.id)], { timeoutMs: 60_000 });
  await bumpCounter('janitor_kills', orphans.length);
  return orphans.length;
}
