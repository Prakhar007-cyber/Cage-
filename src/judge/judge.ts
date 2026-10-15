/**
 * judge.ts — judges one submission: compile, run testcases in batches, check, decide a verdict.
 *
 * Flow: acquire ONE fresh container for this submission → compile (generous limits) → shrink the
 * container's memory to the problem limit → run testcases in batches of N per `docker exec`
 * (amortises exec latency) → stop early on the first failure (configurable) → release the
 * container (it is destroyed, never reused). Borderline CPU times are re-run, median wins.
 * This module has no database access: it can be called by the worker, `cage attack`, and
 * `cage stability` alike.
 */
import { COMPILE_LIMITS, getLanguage, type Language } from '../languages';
import type { Hardening } from '../sandbox/hardening';
import type { RunResult, RunSpec } from '../sandbox/protocol';
import {
  execBatch,
  HostTimeoutError,
  setMemory,
  SupervisorLostError,
  type Container,
  type SandboxProvider,
} from '../sandbox/sandbox';
import { checkBuiltin, type CheckerConfig, type CheckResult } from './checkers';
import { cleanCompileOutput } from './explain';
import {
  BORDERLINE_SAMPLES,
  cpuKillSeconds,
  effectiveCpuLimitMs,
  isBorderline,
  median,
  wallLimitSeconds,
} from './timing';
import { classifyRun, overallVerdict, type Verdict } from './verdict';

export interface Testcase {
  ord: number;
  input: string;
  expected: string;
}

export interface ProblemSpec {
  timeLimitMs: number;
  memoryLimitMb: number;
  outputLimitKb: number;
  checker: CheckerConfig;
  testcases: Testcase[];
}

export interface JudgeOptions {
  provider: SandboxProvider;
  hardening?: Hardening;
  earlyStop: boolean;
  batchSize: number;
  borderlineRerun: boolean;
  machineMultiplier: number;
  taskId?: number | string;
  /** Keep the first 2 KB of stdout in detail (used by the attack suite to read its markers). */
  keepStdout?: boolean;
}

export interface TestResult {
  ord: number;
  verdict: Verdict;
  cpuMs: number;
  wallMs: number;
  memoryKb: number;
  exitCode: number | null;
  signal: number | null;
  reruns: number;
  detail: { stderr?: string; stdout?: string; check?: CheckResult; note?: string; cpuSamples?: number[] };
}

export interface JudgeOutcome {
  verdict: Verdict;
  timeMs: number;
  memoryKb: number;
  compileOutput: string | null;
  results: TestResult[];
  meta: {
    cpuLimitMs: number;
    memoryLimitMb: number;
    machineMultiplier: number;
    borderlineReruns: number;
    warmStart: boolean;
    compileMs?: number;
  };
}

const SUPERVISOR_HEADROOM_MB = 32;

export async function judge(
  languageId: string,
  source: string,
  problem: ProblemSpec,
  opts: JudgeOptions,
): Promise<JudgeOutcome> {
  const lang = getLanguage(languageId);
  const cpuLimitMs = effectiveCpuLimitMs(problem.timeLimitMs, lang, opts.machineMultiplier);
  const memLimitMb = problem.memoryLimitMb + lang.memoryOverheadMb;
  const containerMb = memLimitMb + SUPERVISOR_HEADROOM_MB;
  const limits = { cpuMs: cpuLimitMs, memoryKb: memLimitMb * 1024 };
  const outcome: JudgeOutcome = {
    verdict: 'AC',
    timeMs: 0,
    memoryKb: 0,
    compileOutput: null,
    results: [],
    meta: {
      cpuLimitMs,
      memoryLimitMb: problem.memoryLimitMb,
      machineMultiplier: opts.machineMultiplier,
      borderlineReruns: 0,
      warmStart: false,
    },
  };
  const startMb = lang.compile ? Math.max(COMPILE_LIMITS.memoryMb, containerMb) : containerMb;
  const c = await opts.provider.acquire(lang, {
    memoryMb: startMb,
    ...(opts.hardening ? { hardening: opts.hardening } : {}),
    taskId: opts.taskId,
    // Expiry label for the janitor: worst case is every test hitting the wall limit 3 times.
    lifetimeS: Math.ceil(120 + COMPILE_LIMITS.wallMs / 1000 + problem.testcases.length * 3 * wallLimitSeconds(cpuLimitMs)),
  });
  outcome.meta.warmStart = c.warm;
  let checker: Container | null = null;
  try {
    let files: Record<string, string> | undefined = { [lang.sourceFile]: source };
    if (lang.compile) {
      const ce = await compile(c, lang.compile, files);
      outcome.meta.compileMs = ce.cpuMs;
      if (ce.failed) {
        return { ...outcome, verdict: 'CE', compileOutput: ce.output };
      }
      files = undefined;
    }
    await setMemory(c, containerMb);

    const spec = (t: Testcase): RunSpec => ({
      id: String(t.ord),
      cmd: lang.run,
      stdin: t.input,
      cpuKillS: cpuKillSeconds(cpuLimitMs),
      wallLimitS: wallLimitSeconds(cpuLimitMs),
      outputLimitBytes: problem.outputLimitKb * 1024,
    });

    for (let i = 0; i < problem.testcases.length; i += opts.batchSize) {
      const batch = problem.testcases.slice(i, i + opts.batchSize);
      let runs: RunResult[];
      try {
        runs = await execBatch(c, { files, runs: batch.map(spec), stopOnFailure: opts.earlyStop });
      } catch (e) {
        if (!(e instanceof SupervisorLostError || e instanceof HostTimeoutError)) throw e;
        // The submission killed or froze our supervisor: charge it to the submission, stop.
        const verdict: Verdict = e instanceof HostTimeoutError ? 'TLE' : 'RE';
        outcome.results.push(blankResult(batch[0]!.ord, verdict, e.message));
        break;
      }
      files = undefined;
      const pending: Array<{ t: Testcase; r: RunResult; reruns: number; samples?: number[] }> = [];
      for (const r of runs) {
        const t = batch.find((x) => String(x.ord) === r.id)!;
        let reruns = 0;
        let samples: number[] | undefined;
        if (opts.borderlineRerun && isBorderline(r.cpuMs, cpuLimitMs) && classifyRun(r, limits, lang.oomMarkers) !== 'MLE') {
          samples = [r.cpuMs];
          for (let k = 1; k < BORDERLINE_SAMPLES; k++) {
            const [again] = await execBatch(c, { runs: [spec(t)], stopOnFailure: true });
            if (again) samples.push(again.cpuMs);
          }
          reruns = samples.length - 1;
          outcome.meta.borderlineReruns += reruns;
          r.cpuMs = Math.round(median(samples));
          if (r.cpuMs <= cpuLimitMs && r.signal === 24) r.signal = null; // SIGXCPU only on a slow sample
        }
        pending.push({ t, r, reruns, ...(samples ? { samples } : {}) });
      }
      const checks = await runCheckers(problem.checker, pending, opts, () => checker, (x) => (checker = x));
      for (const [idx, p] of pending.entries()) {
        const runVerdict = classifyRun(p.r, limits, lang.oomMarkers);
        const check = checks[idx];
        const verdict: Verdict = runVerdict === 'OK' ? (check?.ok ? 'AC' : check?.checkerError ? 'IE' : 'WA') : runVerdict;
        outcome.results.push({
          ord: p.t.ord,
          verdict,
          cpuMs: p.r.cpuMs,
          wallMs: p.r.wallMs,
          memoryKb: p.r.memoryKb,
          exitCode: p.r.exitCode,
          signal: p.r.signal,
          reruns: p.reruns,
          detail: {
            ...(p.r.stderr ? { stderr: p.r.stderr.slice(-2000) } : {}),
            ...(opts.keepStdout ? { stdout: p.r.stdout.slice(0, 2048) } : {}),
            ...(check && runVerdict === 'OK' ? { check } : {}),
            ...(p.samples ? { cpuSamples: p.samples } : {}),
          },
        });
      }
      if (opts.earlyStop && outcome.results.some((r) => r.verdict !== 'AC')) break;
    }
  } finally {
    await opts.provider.release(c).catch(() => undefined);
    const ch = checker as Container | null;
    if (ch) await opts.provider.release(ch).catch(() => undefined);
  }
  outcome.verdict = overallVerdict(outcome.results);
  outcome.timeMs = Math.max(0, ...outcome.results.map((r) => r.cpuMs));
  outcome.memoryKb = Math.max(0, ...outcome.results.map((r) => r.memoryKb));
  return outcome;
}

async function compile(c: Container, cmd: string[], files: Record<string, string>) {
  await setMemory(c, COMPILE_LIMITS.memoryMb);
  const [r] = await execBatch(c, {
    files,
    stopOnFailure: true,
    runs: [
      {
        id: 'compile',
        cmd,
        stdin: '',
        cpuKillS: COMPILE_LIMITS.cpuMs / 1000,
        wallLimitS: COMPILE_LIMITS.wallMs / 1000,
        outputLimitBytes: COMPILE_LIMITS.outputKb * 1024,
        stderrLimitBytes: COMPILE_LIMITS.outputKb * 1024,
      },
    ],
  });
  if (!r) return { failed: true, output: 'compiler produced no result', cpuMs: 0 };
  const failed = r.exitCode !== 0 || r.signal !== null || r.wallTimeout;
  let output = cleanCompileOutput(`${r.stdout}${r.stderr}`);
  if (r.wallTimeout || r.signal === 24) output = `compilation exceeded its time limit\n${output}`;
  if (r.oomKilled) output = `compilation exceeded its memory limit\n${output}`;
  return { failed, output, cpuMs: r.cpuMs };
}

/** Built-in checkers run on the host; a custom checker runs in its own sandbox container. */
async function runCheckers(
  cfg: CheckerConfig,
  pending: Array<{ t: Testcase; r: RunResult }>,
  opts: JudgeOptions,
  getChecker: () => Container | null,
  setChecker: (c: Container) => void,
): Promise<Array<CheckResult | undefined>> {
  if (cfg.mode !== 'custom') {
    return pending.map((p) => (p.r.exitCode === 0 && !p.r.outputExceeded ? checkBuiltin(cfg, p.t.expected, p.r.stdout) : undefined));
  }
  const ok = pending.filter((p) => p.r.exitCode === 0 && p.r.signal === null && !p.r.outputExceeded);
  if (ok.length === 0) return pending.map(() => undefined);
  const lang: Language = getLanguage(cfg.language);
  let checker = getChecker();
  const files: Record<string, string> = {};
  if (!checker) {
    checker = await opts.provider.acquire(lang, { memoryMb: COMPILE_LIMITS.memoryMb, role: 'checker', taskId: opts.taskId });
    setChecker(checker);
    files[lang.sourceFile] = cfg.source;
    if (lang.compile) {
      const ce = await compile(checker, lang.compile, files);
      if (ce.failed) return pending.map(() => ({ ok: false, checkerError: true, message: 'checker failed to compile' }));
      delete files[lang.sourceFile];
    }
    await setMemory(checker, 256);
  }
  for (const p of ok) {
    files[`in_${p.t.ord}`] = p.t.input;
    files[`exp_${p.t.ord}`] = p.t.expected;
    files[`out_${p.t.ord}`] = p.r.stdout;
  }
  const res = await execBatch(checker, {
    files,
    stopOnFailure: false,
    runs: ok.map((p) => ({
      id: String(p.t.ord),
      cmd: [...lang.run, `in_${p.t.ord}`, `exp_${p.t.ord}`, `out_${p.t.ord}`],
      stdin: '',
      cpuKillS: 5,
      wallLimitS: 10,
      outputLimitBytes: 4096,
    })),
  });
  return pending.map((p) => {
    const r = res.find((x) => x.id === String(p.t.ord));
    if (!r) return undefined;
    const message = r.stdout.split('\n')[0]?.slice(0, 200) || undefined;
    if (r.exitCode === 0) return { ok: true, ...(message ? { message } : {}) };
    if (r.exitCode === 1) return { ok: false, ...(message ? { message } : {}) };
    return { ok: false, checkerError: true, message: `checker exited with ${r.exitCode ?? r.signal}` };
  });
}

function blankResult(ord: number, verdict: Verdict, note: string): TestResult {
  return { ord, verdict, cpuMs: 0, wallMs: 0, memoryKb: 0, exitCode: null, signal: null, reruns: 0, detail: { note } };
}
