/**
 * workerMain.ts — a standalone worker PROCESS (no HTTP): N worker loops + reaper + janitor.
 *
 * Exists so workers can be scaled and killed independently of the API (the chaos script and the
 * crash-recovery integration test kill these processes on purpose). Run: npm run worker
 */
import { config } from './config';
import { pool } from './db';
import { startBackground } from './main';

const bg = await startBackground({ workers: config.workers, log: (m) => console.log(m) });
console.log(
  `[workerMain ${process.pid}] ${config.workers} worker(s) running (pool=${config.pool.enabled})`,
);

let stopping = false;
async function shutdown(sig: string) {
  if (stopping) return;
  stopping = true;
  console.log(`[workerMain ${process.pid}] ${sig}: finishing in-flight work...`);
  await bg.stop();
  await pool.end();
  process.exit(0);
}
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
