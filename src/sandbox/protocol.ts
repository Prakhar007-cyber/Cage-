/**
 * protocol.ts — the JSON contract between the host and supervisor.py inside the container.
 *
 * The host sends one request on stdin; the supervisor answers with a single line
 * `CAGE-RESULT:<nonce>:<json>`. The random nonce means a stray line that merely *looks* like a
 * result (for example printed by a compromised child) is ignored.
 */
import { randomBytes } from 'node:crypto';

export interface RunSpec {
  id: string;
  cmd: string[];
  stdin: string;
  /** CPU seconds after which the kernel kills the process (RLIMIT_CPU). */
  cpuKillS: number;
  wallLimitS: number;
  outputLimitBytes: number;
  stderrLimitBytes?: number;
  stackMb?: number;
}

export interface RunResult {
  id: string;
  exitCode: number | null;
  signal: number | null;
  cpuMs: number;
  wallMs: number;
  memoryKb: number;
  /** CPU used by the whole container cgroup during the run (-1 if unavailable). */
  cgroupCpuMs: number;
  oomKilled: boolean;
  outputExceeded: boolean;
  wallTimeout: boolean;
  stdout: string;
  stderr: string;
  spawnError?: string;
}

export interface BatchRequest {
  files?: Record<string, string>;
  runs: RunSpec[];
  stopOnFailure: boolean;
}

export function newNonce(): string {
  return randomBytes(12).toString('hex');
}

const b64 = (s: string) => Buffer.from(s, 'utf8').toString('base64');
const unb64 = (s: unknown) =>
  typeof s === 'string' ? Buffer.from(s, 'base64').toString('utf8') : '';

export function buildRequest(nonce: string, req: BatchRequest): string {
  const files: Record<string, string> = {};
  for (const [name, content] of Object.entries(req.files ?? {})) files[name] = b64(content);
  return JSON.stringify({
    nonce,
    files,
    stop_on_failure: req.stopOnFailure,
    runs: req.runs.map((r) => ({
      id: r.id,
      cmd: r.cmd,
      stdin_b64: b64(r.stdin),
      cpu_kill: r.cpuKillS,
      wall_limit: r.wallLimitS,
      output_limit: r.outputLimitBytes,
      stderr_limit: r.stderrLimitBytes ?? 8192,
      stack_mb: r.stackMb ?? 64,
    })),
  });
}

/**
 * CPU charged to a run. Normally the wait4 figure (exact, excludes our supervisor). If the
 * container's cgroup saw clearly more CPU than wait4 reports, the program hid work in processes
 * it never waited for (for example a detached child), so the cgroup figure is charged instead.
 */
export function chargedCpuMs(waitCpuMs: number, cgroupCpuMs: number): number {
  if (cgroupCpuMs < 0) return waitCpuMs;
  const slack = 100 + waitCpuMs * 0.05;
  return cgroupCpuMs - waitCpuMs > slack ? cgroupCpuMs : waitCpuMs;
}

/** Returns null when no valid result line with our nonce exists (supervisor died or was killed). */
export function parseResponse(stdout: string, nonce: string): RunResult[] | null {
  const prefix = `CAGE-RESULT:${nonce}:`;
  const line = stdout.split('\n').find((l) => l.startsWith(prefix));
  if (!line) return null;
  let parsed: { results?: Array<Record<string, unknown>> };
  try {
    parsed = JSON.parse(line.slice(prefix.length)) as typeof parsed;
  } catch {
    return null;
  }
  return (parsed.results ?? []).map((r) => {
    const num = (k: string) => (typeof r[k] === 'number' ? (r[k] as number) : 0);
    const waitCpuMs = Math.round((num('cpu_user') + num('cpu_sys')) * 1000);
    const cgroupCpuMs =
      typeof r.cgroup_cpu === 'number' && r.cgroup_cpu >= 0 ? Math.round(r.cgroup_cpu * 1000) : -1;
    return {
      id: String(r.id),
      exitCode: typeof r.exit_code === 'number' ? r.exit_code : null,
      signal: typeof r.signal === 'number' ? r.signal : null,
      cpuMs: chargedCpuMs(waitCpuMs, cgroupCpuMs),
      cgroupCpuMs,
      wallMs: Math.round(num('wall') * 1000),
      memoryKb: num('max_rss_kb'),
      oomKilled: r.oom_killed === true,
      outputExceeded: r.output_exceeded === true,
      wallTimeout: r.wall_timeout === true,
      stdout: unb64(r.stdout_b64),
      stderr: unb64(r.stderr_b64),
      ...(typeof r.spawn_error === 'string' ? { spawnError: r.spawn_error } : {}),
    };
  });
}
