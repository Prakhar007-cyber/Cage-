/**
 * main.ts — `npm run dev`: migrations, HTTP API, workers, reaper, janitor and warm pool in one
 * process. startBackground() is shared with workerMain.ts (workers without the API).
 * SIGINT/SIGTERM trigger a graceful shutdown: stop accepting, finish in-flight work, drain pool.
 */
import { config } from './config';
import { migrate, pool } from './db';
import { reapAnalyses } from './queue/analyses';
import { queueDepth, reap } from './queue/tasks';
import { Worker } from './queue/worker';
import { sweepOrphans } from './sandbox/janitor';
import { WarmPool } from './sandbox/pool';
import { coldProvider, type SandboxProvider } from './sandbox/sandbox';
import { metricsState } from './services/metrics';

export async function startBackground(opts: { workers: number; log?: (m: string) => void }) {
  const log = opts.log ?? (() => undefined);
  let warm: WarmPool | null = null;
  let provider: SandboxProvider = coldProvider;
  if (config.pool.enabled && opts.workers > 0) {
    warm = new WarmPool(config.pool.min, config.pool.max);
    await warm.warmUp();
    provider = warm;
    metricsState.pool = warm;
  }
  const workers = Array.from({ length: opts.workers }, () => new Worker({ provider, log }));
  for (const w of workers) await w.start();

  const timers = [
    setInterval(() => {
      reap()
        .then(
          (r) =>
            (r.requeued || r.dead) &&
            log(`[reaper] requeued ${r.requeued}, dead-lettered ${r.dead}`),
        )
        .catch((e) => log(`[reaper] ${String(e)}`));
      reapAnalyses()
        .then((n) => n && log(`[reaper] requeued ${n} analysis job(s)`))
        .catch((e) => log(`[reaper] ${String(e)}`));
      if (warm)
        queueDepth()
          .then((d) => warm!.resize(d))
          .catch(() => undefined);
    }, config.reaperIntervalMs),
    setInterval(() => {
      sweepOrphans()
        .then((n) => n && log(`[janitor] removed ${n} orphan container(s)`))
        .catch((e) => log(`[janitor] ${String(e)}`));
    }, config.janitorIntervalMs),
  ];

  return {
    workers,
    pool: warm,
    async stop() {
      timers.forEach(clearInterval);
      await Promise.all(workers.map((w) => w.stop()));
      await warm?.drain();
    },
  };
}

const isEntry = process.argv[1]?.replace(/\\/g, '/').endsWith('src/main.ts');
if (isEntry) {
  const applied = await migrate();
  if (applied.length) console.log(`applied migrations: ${applied.join(', ')}`);
  const { createApp } = await import('./api/app');
  const app = await createApp();
  const server = app.listen(config.port, () =>
    console.log(`Cage API on http://localhost:${config.port} (${config.platform})`),
  );
  const bg = await startBackground({ workers: config.workers, log: (m) => console.log(m) });
  console.log(
    `${config.workers} worker(s) started, warm pool ${config.pool.enabled ? 'on' : 'off'}`,
  );
  let stopping = false;
  const shutdown = async (sig: string) => {
    if (stopping) return;
    stopping = true;
    console.log(`${sig}: graceful shutdown (finishing in-flight submissions)...`);
    server.close();
    await bg.stop();
    await pool.end();
    process.exit(0);
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}
