/**
 * analysisJob.ts — what a worker does with a claimed analysis: heartbeat the lease, build the
 * context, run the analyser in sandboxes, write the result through the fence.
 * User-level problems (no generator, reference crashes, does not compile) fail permanently;
 * infrastructure errors (Docker trouble) are retried like judging tasks.
 */
import { config } from '../config';
import { runComplexity } from '../analysis/runComplexity';
import { runCounterexample } from '../analysis/runCounterexample';
import { AnalysisError } from '../analysis/session';
import type { SandboxProvider } from '../sandbox/sandbox';
import { loadAnalysisContext } from '../services/analyses';
import { failAnalysis, finishAnalysis, renewAnalysisLease, type ClaimedAnalysis } from './analyses';

export async function processAnalysis(
  a: ClaimedAnalysis,
  opts: { provider: SandboxProvider; machineMultiplier: number; log: (m: string) => void },
): Promise<void> {
  const beat = setInterval(
    () => {
      renewAnalysisLease(a).catch(() => undefined);
    },
    Math.max(1000, config.leaseMs / 3),
  );
  const started = Date.now();
  try {
    const ctx = await loadAnalysisContext(a.submissionId, {
      provider: opts.provider,
      machineMultiplier: opts.machineMultiplier,
      label: `analysis-${a.id}`,
    });
    if (!ctx) throw new AnalysisError('submission or problem generator disappeared');
    const result =
      a.kind === 'complexity' ? await runComplexity(ctx) : await runCounterexample(ctx);
    const written = await finishAnalysis(a, { ...result, durationMs: Date.now() - started });
    opts.log(`analysis ${a.id} (${a.kind}) ${written ? 'done' : 'discarded by fence'}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    const state = await failAnalysis(a, msg, !(e instanceof AnalysisError)).catch(() => 'stale');
    opts.log(`analysis ${a.id} (${a.kind}) failed: ${msg.split('\n')[0]} -> ${state}`);
  } finally {
    clearInterval(beat);
  }
}
