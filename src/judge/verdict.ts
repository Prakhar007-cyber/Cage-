/**
 * verdict.ts — turns one raw run measurement into a verdict, and many test verdicts into one.
 *
 * Priority for a single run (first match wins), and why:
 *   IE  the supervisor could not even start the program (our fault, never the user's)
 *   OLE output cap exceeded: we killed it, so its exit status is our doing, not its own
 *   MLE cgroup OOM kill, peak RSS above the limit, or the runtime's own out-of-memory error
 *   TLE CPU over the limit, SIGXCPU, or the wall-clock backstop fired
 *   RE  any other signal or non-zero exit code
 *   OK  ran cleanly: the checker decides AC or WA
 * Limit verdicts outrank RE because a process killed for breaking a limit always "crashes".
 * The submission verdict is the verdict of the first non-AC testcase in testcase order.
 */
import type { RunResult } from '../sandbox/protocol';

export const VERDICTS = ['AC', 'WA', 'TLE', 'MLE', 'RE', 'CE', 'OLE', 'IE'] as const;
export type Verdict = (typeof VERDICTS)[number];

export interface RunLimits {
  cpuMs: number;
  memoryKb: number;
}

export const SIGNALS: Record<number, string> = {
  4: 'SIGILL',
  6: 'SIGABRT',
  7: 'SIGBUS',
  8: 'SIGFPE',
  9: 'SIGKILL',
  11: 'SIGSEGV',
  13: 'SIGPIPE',
  15: 'SIGTERM',
  24: 'SIGXCPU',
  25: 'SIGXFSZ',
  31: 'SIGSYS',
};
export const SIGXCPU = 24;

export function signalName(sig: number | null): string | null {
  return sig === null ? null : (SIGNALS[sig] ?? `signal ${sig}`);
}

export function classifyRun(
  r: RunResult,
  limits: RunLimits,
  oomMarkers: string[] = [],
): Verdict | 'OK' {
  if (r.spawnError) return 'IE';
  if (r.outputExceeded) return 'OLE';
  if (r.oomKilled || r.memoryKb > limits.memoryKb) return 'MLE';
  // The runtime itself noticed the limit (V8 heap abort, Python MemoryError, std::bad_alloc).
  const crashed = r.signal !== null || r.exitCode !== 0;
  if (crashed && oomMarkers.some((m) => r.stderr.includes(m))) return 'MLE';
  if (r.wallTimeout || r.cpuMs > limits.cpuMs || r.signal === SIGXCPU) return 'TLE';
  if (r.signal !== null || r.exitCode !== 0) return 'RE';
  return 'OK';
}

export function overallVerdict(tests: Array<{ ord: number; verdict: Verdict }>): Verdict {
  const sorted = [...tests].sort((a, b) => a.ord - b.ord);
  return sorted.find((t) => t.verdict !== 'AC')?.verdict ?? 'AC';
}
