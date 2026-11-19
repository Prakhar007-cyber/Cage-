/**
 * worker.ts — a judging worker loop: claim → judge → finalize, with lease heartbeats.
 *
 * Several Worker instances can run in one process (each is an async loop; the parallel work
 * happens inside Docker), and several processes can run side by side: SKIP LOCKED keeps them
 * from stepping on each other. When no judging task waits, a worker runs one background analysis. stop() is graceful: no new claims, the in-flight job finishes.
 */
import { randomBytes } from 'node:crypto';
import os from 'node:os';
import { config } from '../config';
import { pool } from '../db';
import { judge } from '../judge/judge';
import { loadMachineMultiplier } from '../judge/timing';
import { InfraError, type SandboxProvider } from '../sandbox/sandbox';
import { loadProblemSpec } from '../services/problems';
import { claimAnalysis } from './analyses';
import { processAnalysis } from './analysisJob';
import { claim, finalize, renewLease, retryOrDeadLetter, type ClaimedTask } from './tasks';

export interface WorkerOptions {
  provider: SandboxProvider;
  pollMs?: number;
  log?: (msg: string) => void;
}

export class Worker {
  readonly id = `${os.hostname()}:${process.pid}:${randomBytes(3).toString('hex')}`;
  private running = false;
  private loopDone: Promise<void> = Promise.resolve();
  private multiplier = 1;
  processed = 0;

  constructor(private readonly opts: WorkerOptions) {}

  async start(): Promise<void> {
    this.multiplier = await loadMachineMultiplier(pool, config.host);
    this.running = true;
    this.loopDone = this.loop();
  }

  /** Graceful: stop claiming and wait for the current submission to finish. */
  async stop(): Promise<void> {
    this.running = false;
    await this.loopDone;
  }

  private log(msg: string) {
    (this.opts.log ?? console.log)(`[worker ${this.id}] ${msg}`);
  }

  private async loop(): Promise<void> {
    while (this.running) {
      let task: ClaimedTask | null = null;
      try {
        task = await claim(this.id);
      } catch (e) {
        this.log(`claim failed: ${String(e)}`);
      }
      if (!task) {
        // Idle: background analyses run only when no judging task is waiting.
        if (await this.tryAnalysis()) continue;
        await new Promise((r) => setTimeout(r, this.opts.pollMs ?? 200));
        continue;
      }
      await this.process(task);
      this.processed++;
    }
  }

  private async tryAnalysis(): Promise<boolean> {
    const a = await claimAnalysis(this.id).catch(() => null);
    if (!a) return false;
    await processAnalysis(a, {
      provider: this.opts.provider,
      machineMultiplier: this.multiplier,
      log: (m) => this.log(m),
    });
    return true;
  }

  async process(task: ClaimedTask): Promise<void> {
    // Heartbeat: renew the lease at a third of its length so one missed beat is not fatal.
    const beat = setInterval(
      () => {
        renewLease(task).catch(() => undefined);
      },
      Math.max(1000, config.leaseMs / 3),
    );
    try {
      const s = await pool.query<{ problem_id: number; language: string; source: string }>(
        'SELECT problem_id, language, source FROM submissions WHERE id = $1',
        [task.submissionId],
      );
      const sub = s.rows[0];
      const problem = sub ? await loadProblemSpec(sub.problem_id) : null;
      if (!sub || !problem) throw new Error('submission or problem disappeared');
      const outcome = await judge(sub.language, sub.source, problem, {
        provider: this.opts.provider,
        earlyStop: config.earlyStop,
        batchSize: config.batchSize,
        borderlineRerun: config.borderlineRerun,
        machineMultiplier: this.multiplier,
        taskId: task.id,
      });
      const written = await finalize(task, outcome);
      if (!written) this.log(`task ${task.id}: lease lost, verdict discarded by fence`);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      const state = await retryOrDeadLetter(task, msg).catch(() => 'stale');
      this.log(
        `task ${task.id} failed (${e instanceof InfraError ? 'infra' : 'error'}): ${msg} -> ${state}`,
      );
    } finally {
      clearInterval(beat);
    }
  }
}
