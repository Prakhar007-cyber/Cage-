/**
 * runCounterexample.ts — Feature G: find the SMALLEST input on which a submission is wrong.
 *
 * Generated cases (search.ts) are run through the reference and the submission, each in its own
 * sandbox. A case fails when the submission crashes / times out / exceeds memory, or when its
 * output disagrees with the reference under the problem's own checker. Phase 1 stops at the
 * first failing batch; shrinking then lowers n, then the value bound (search.ts), keeping the
 * smallest failure. A case where the REFERENCE fails is skipped (and counted): the generator
 * produced something outside the problem's constraints, which is not the submission's fault.
 *
 * Privacy: this reveals the reference's output on generated inputs, never a hidden testcase.
 * The API refuses it during a running contest, where it would be an answer oracle.
 */
import { checkBuiltin } from '../judge/checkers';
import { effectiveCpuLimitMs } from '../judge/timing';
import { classifyRun } from '../judge/verdict';
import { getLanguage } from '../languages';
import type { AnalysisContext } from './runComplexity';
import { chunks, phase1Plan, shrinkSizePlan, shrinkValuePlan, smaller, type Case } from './search';
import { AnalysisError, genInput, openAll, RUNS_PER_EXEC, type ProgramSession } from './session';

export interface Failure {
  c: Case;
  kind: string;
  input: string;
  expected: string;
  got: string;
  stderr: string;
}

export interface CounterexampleResult {
  found: boolean;
  testsRun: number;
  phase1Tests: number;
  phase2Tests: number;
  /** Cases skipped because the reference itself failed on them. */
  skipped: number;
  failure: (Omit<Failure, 'c'> & Case) | null;
  summary: string;
}

const GEN_LIMITS = { cpuMs: 5_000, memoryMb: 256, outputBytes: 1 << 20 };
const SHOW = 4096;

export async function runCounterexample(ctx: AnalysisContext): Promise<CounterexampleResult> {
  if (!ctx.reference) throw new AnalysisError('this problem has no reference solution');
  if (ctx.problem.checker.mode === 'custom') {
    throw new AnalysisError('counterexample search needs a built-in checker (exact/tokens/float)');
  }
  const limitOf = (lang: string) =>
    effectiveCpuLimitMs(ctx.problem.timeLimitMs, getLanguage(lang), ctx.machineMultiplier);
  const subLimitMs = limitOf(ctx.submission.language);
  const mem = ctx.problem.memoryLimitMb;
  const out = ctx.problem.outputLimitKb * 1024;
  const o = { provider: ctx.provider, label: ctx.label };
  const sessions = await openAll([
    ['generator', ctx.generator, GEN_LIMITS, o],
    // The reference gets slack: it must never be the reason a case is skipped on a slow box.
    [
      'reference',
      ctx.reference,
      { cpuMs: 3 * limitOf(ctx.reference.language), memoryMb: mem, outputBytes: out },
      o,
    ],
    ['your program', ctx.submission, { cpuMs: subLimitMs, memoryMb: mem, outputBytes: out }, o],
  ]);
  const [gen, ref, sub] = sessions as [ProgramSession, ProgramSession, ProgramSession];
  let skipped = 0;

  async function evaluate(cases: Case[]): Promise<Failure[]> {
    const generated = await gen.run(cases.map((c) => genInput(c.n, c.maxv, c.seed)));
    const inputs = generated.map((r, i) => {
      if (r.exitCode !== 0 || r.signal !== null) {
        const c = cases[i]!;
        throw new AnalysisError(`generator failed for n=${c.n} maxv=${c.maxv} seed=${c.seed}`);
      }
      return r.stdout;
    });
    const [refRuns, subRuns] = await Promise.all([ref.run(inputs), sub.run(inputs)]);
    const refLimits = { cpuMs: ref.limits.cpuMs, memoryKb: ref.limits.memoryMb * 1024 };
    const subLimits = { cpuMs: subLimitMs, memoryKb: sub.limits.memoryMb * 1024 };
    const failures: Failure[] = [];
    cases.forEach((c, i) => {
      const r = refRuns[i]!;
      const s = subRuns[i]!;
      if (classifyRun(r, refLimits, ref.lang.oomMarkers) !== 'OK') {
        skipped++;
        return;
      }
      let kind: string = classifyRun(s, subLimits, sub.lang.oomMarkers);
      if (kind === 'OK')
        kind = checkBuiltin(ctx.problem.checker, r.stdout, s.stdout).ok ? 'OK' : 'WA';
      if (kind !== 'OK') {
        failures.push({
          c,
          kind,
          input: inputs[i]!,
          expected: r.stdout,
          got: s.stdout,
          stderr: s.stderr,
        });
      }
    });
    return failures;
  }

  async function search(plan: Case[]): Promise<{ best: Failure | null; tests: number }> {
    let tests = 0;
    for (const part of chunks(plan, RUNS_PER_EXEC)) {
      const failures = await evaluate(part);
      tests += part.length;
      if (failures.length) {
        let best: Failure | null = null;
        for (const f of failures) if (smaller(f, best)) best = f;
        return { best, tests };
      }
    }
    return { best: null, tests };
  }

  try {
    const p1 = await search(phase1Plan(ctx.generator.maxN));
    if (!p1.best) {
      const summary = `No difference from the reference in ${p1.tests} generated tests (n ≤ ${Math.min(30, ctx.generator.maxN)}, values up to 1e9). This is evidence, not proof, of correctness.`;
      return {
        found: false,
        testsRun: p1.tests,
        phase1Tests: p1.tests,
        phase2Tests: 0,
        skipped,
        failure: null,
        summary,
      };
    }
    let best = p1.best;
    const a = await search(shrinkSizePlan(best.c));
    if (a.best && smaller(a.best, best)) best = a.best;
    const b = await search(shrinkValuePlan(best.c));
    if (b.best && smaller(b.best, best)) best = b.best;
    const p2 = { tests: a.tests + b.tests };
    const failure = {
      ...best.c,
      kind: best.kind,
      input: best.input.slice(0, SHOW),
      expected: best.expected.slice(0, SHOW),
      got: best.got.slice(0, SHOW),
      stderr: best.stderr.slice(-2000),
    };
    return {
      found: true,
      testsRun: p1.tests + p2.tests,
      phase1Tests: p1.tests,
      phase2Tests: p2.tests,
      skipped,
      failure,
      summary: describe(failure, p1.tests, p2.tests),
    };
  } finally {
    await Promise.all(sessions.map((s) => s.close()));
  }
}

const KIND_TEXT: Record<string, string> = {
  WA: 'gives a wrong answer',
  RE: 'crashes',
  TLE: 'exceeds the time limit',
  MLE: 'exceeds the memory limit',
  OLE: 'prints too much output',
  IE: 'could not be run',
};

function describe(f: Omit<Failure, 'c'> & Case, p1: number, p2: number): string {
  const what = KIND_TEXT[f.kind] ?? `fails (${f.kind})`;
  const oneLine = f.input.trim().replace(/\s*\n\s*/g, ' / ');
  let s = `Your program ${what} on an input of size n = ${f.n} with values within ±${f.maxv.toLocaleString('en-US')}: "${oneLine.slice(0, 120)}".`;
  if (f.kind === 'WA')
    s += ` Expected "${f.expected.trim().slice(0, 60)}", got "${f.got.trim().slice(0, 60)}".`;
  const shrink = p2 ? `, then shrunk using ${p2} more` : ' (already the smallest possible case)';
  return `${s} Found after ${p1} generated tests${shrink}.`;
}
