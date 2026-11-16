/**
 * janitor.ts — removes orphaned sandbox containers.
 *
 * Every Cage container carries labels: cage=1, cage.task=<task id|none>, cage.expires=<unix s>.
 * A container is an orphan when (a) it is past its expiry, (b) it is no longer running, or
 * (c) its task is no longer 'running' in the database (the worker that owned it crashed and the
 * task was reaped or finished elsewhere). Orphans are force-removed and counted for /metrics.
 * Rule (c) applies only to containers of THIS instance (cage.instance label, derived from the
 * database URL): another deployment's task ids live in another database, so judging them from
 * ours would kill its live containers. Found when the test suite and a dev server, sharing one
 * Docker daemon, killed each other's sandboxes.
 */
import { config } from '../config';
import { bumpCounter, pool } from '../db';
import { docker } from './docker';

export interface Listed {
  id: string;
  task: string;
  expires: number;
  state: string;
  role: string;
  instance: string;
}

export async function listCageContainers(): Promise<Listed[]> {
  const r = await docker([
    'ps',
    '-a',
    '--filter',
    'label=cage=1',
    '--format',
    '{{.ID}}\t{{.Label "cage.task"}}\t{{.Label "cage.expires"}}\t{{.State}}\t{{.Label "cage.role"}}\t{{.Label "cage.instance"}}',
  ]);
  if (r.code !== 0) throw new Error(`docker ps failed: ${r.stderr}`);
  return r.stdout
    .split('\n')
    .filter(Boolean)
    .map((line) => {
      const [id = '', task = 'none', expires = '0', state = '', role = '', instance = ''] =
        line.split('\t');
      return { id, task, expires: Number(expires), state, role, instance };
    })
    .filter((c) => c.instance === '' || c.instance === config.instance);
}

/**
 * Pure orphan rule (unit-tested). Expired or stopped containers are always orphans. The "its task
 * is no longer running" rule is applied only to containers labelled with OUR instance: an
 * unlabelled container may belong to another database, where its task id means something else.
 */
export function isOrphan(c: Listed, nowS: number, runningTasks: Set<number>, instance: string) {
  if (c.expires > 0 && c.expires < nowS) return true;
  if (c.state !== 'running' && c.state !== 'created') return true;
  if (c.instance !== instance) return false;
  const task = Number(c.task);
  return Number.isInteger(task) && task > 0 && !runningTasks.has(task);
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
  const orphans = containers.filter((c) => isOrphan(c, nowS, running, config.instance));
  if (orphans.length === 0) return 0;
  await docker(['rm', '-f', ...orphans.map((o) => o.id)], { timeoutMs: 60_000 });
  await bumpCounter('janitor_kills', orphans.length);
  return orphans.length;
}
