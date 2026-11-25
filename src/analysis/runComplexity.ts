/**
 * runComplexity.ts — Feature F: empirical complexity analysis of a submission.
 *
 * 1. The problem's generator builds one input per size on a doubling ladder up to maxN.
 * 2. The submission (and the reference, if any) runs each size 3 times; the median CPU time
 *    (wait4 + cgroup, the same clock the judge uses) is the measurement.
 * 3. Growth stops at the first size whose CPU time exceeds the limit (runs are allowed up to 2×
 *    the limit so that point is still measured), or on a crash/MLE.
 * 4. complexity.ts fits growth classes; if the submission never reached maxN, the fitted curve
 *    projects its CPU time there. That is the useful sentence for a learner: "accepted on the
 *    tests, but O(n²) — at the real maximum input it would need ~40 s".
 */
import { getLanguage } from '../languages';
import type { ProblemSpec } from '../judge/judge';
import { effectiveCpuLimitMs, median } from '../judge/timing';
import { classifyRun } from '../judge/verdict';
import type { SandboxProvider } from '../sandbox/sandbox';
import {
  bandLabel,
  fitComplexity,
  project,
  rank,
  sizeLadder,
  type ComplexityFit,
  type Point,
} from './complexity';
import {
  AnalysisError,
  genInput,
  openAll,
  type ProgramSession,
  type ProgramSource,
} from './session';

export interface AnalysisContext {
  submission: ProgramSource;
  problem: ProblemSpec;
  generator: ProgramSource & { maxN: number };
  reference: ProgramSource | null;
  provider: SandboxProvider;
  machineMultiplier: number;
  /** Container label (non-numeric), e.g. "analysis-12". */
  label: string;
}

export interface Series {
  language: string;
  cpuLimitMs: number;
  points: Array<Point & { memoryKb: number }>;
  /** First size whose CPU time exceeded the limit. */
  exceededAt: number | null;
  failure: { n: number; verdict: string } | null;
  fit: ComplexityFit | null;
  band: string;
  projectedMsAtMaxN: number | null;
}

export interface ComplexityResult {
  maxN: number;
  sizes: number[];
  submission: Series;
  reference: Series | null;
  verdict: 'ok' | 'too-slow' | 'slower-than-reference' | 'inconclusive';
  summary: string;
}

const REPS = 3;
const GEN_LIMITS = { cpuMs: 10_000, memoryMb: 512, outputBytes: 32 << 20 };

export async function runComplexity(ctx: AnalysisContext): Promise<ComplexityResult> {
  const maxN = ctx.generator.maxN;
  const sizes = sizeLadder(maxN);
  const limitOf = (p: ProgramSource) =>
    effectiveCpuLimitMs(ctx.problem.timeLimitMs, getLanguage(p.language), ctx.machineMultiplier);
  const progLimits = (p: ProgramSource) => ({
    // Allow 2× the limit so the first too-slow size is still measured, not just killed.
    cpuMs: 2 * limitOf(p),
    memoryMb: ctx.problem.memoryLimitMb,
    outputBytes: ctx.problem.outputLimitKb * 1024,
  });
  const o = { provider: ctx.provider, label: ctx.label };
  const sessions = await openAll([
    ['generator', ctx.generator, GEN_LIMITS, o],
    ['your program', ctx.submission, progLimits(ctx.submission), o],
    ...(ctx.reference ? [['reference', ctx.reference, progLimits(ctx.reference), o] as const] : []),
  ] as Array<Parameters<typeof openAll>[0][number]>);
  const [gen, sub, ref] = sessions as [ProgramSession, ProgramSession, ProgramSession?];
  try {
    const generated = await gen.run(sizes.map((n) => genInput(n, 0, 1)));
    const inputs = generated.map((r, i) => {
      if (r.exitCode !== 0 || r.signal !== null || r.outputExceeded) {
        throw new AnalysisError(
          `generator failed for n=${sizes[i]} (exit ${r.exitCode}, signal ${r.signal})`,
        );
      }
      return r.stdout;
    });
    const subSeries = await measure(
      sub,
      ctx.submission,
      limitOf(ctx.submission),
      sizes,
      inputs,
      maxN,
    );
    const refSeries =
      ref && ctx.reference
        ? await measure(ref, ctx.reference, limitOf(ctx.reference), sizes, inputs, maxN)
        : null;
    return {
      maxN,
      sizes,
      submission: subSeries,
      reference: refSeries,
      ...judgeSeries(subSeries, refSeries, maxN),
    };
  } finally {
    await Promise.all(sessions.map((s) => s.close()));
  }
}

async function measure(
  s: ProgramSession,
  prog: ProgramSource,
  cpuLimitMs: number,
  sizes: number[],
  inputs: string[],
  maxN: number,
): Promise<Series> {
  const lang = getLanguage(prog.language);
  const series: Series = {
    language: prog.language,
    cpuLimitMs,
    points: [],
    exceededAt: null,
    failure: null,
    fit: null,
    band: 'not enough data',
    projectedMsAtMaxN: null,
  };
  for (const [i, n] of sizes.entries()) {
    const runs = await s.run(Array.from({ length: REPS }, () => inputs[i]!));
    const limits = { cpuMs: s.limits.cpuMs, memoryKb: s.limits.memoryMb * 1024 };
    const bad = runs.map((r) => classifyRun(r, limits, lang.oomMarkers)).find((v) => v !== 'OK');
    if (bad && bad !== 'TLE') {
      series.failure = { n, verdict: bad };
      break;
    }
    if (bad === 'TLE') {
      // Killed at 2× the limit: we only know a lower bound, so it is not used for fitting.
      series.exceededAt = n;
      break;
    }
    const cpuMs = Math.round(median(runs.map((r) => r.cpuMs)));
    series.points.push({ n, cpuMs, memoryKb: Math.max(...runs.map((r) => r.memoryKb)) });
    if (cpuMs > cpuLimitMs) {
      series.exceededAt = n;
      break;
    }
  }
  series.fit = fitComplexity(series.points);
  if (series.fit) series.band = bandLabel(series.fit);
  const lastN = series.points.at(-1)?.n ?? 0;
  const bestFit = series.fit?.fits.find((f) => f.id === series.fit?.best);
  if (bestFit && lastN < maxN) {
    // Growth is monotone: a projection can never be below a time already measured.
    const measured = Math.max(
      ...series.points.map((p) => p.cpuMs),
      series.exceededAt ? 2 * cpuLimitMs : 0,
    );
    series.projectedMsAtMaxN = Math.round(Math.max(project(bestFit, maxN), measured));
  }
  return series;
}

const fmtMs = (ms: number) =>
  ms >= 120_000
    ? `${(ms / 60_000).toFixed(1)} min`
    : ms >= 2000
      ? `${(ms / 1000).toFixed(1)} s`
      : `${Math.round(ms)} ms`;
const fmtN = (n: number) => n.toLocaleString('en-US');

function judgeSeries(
  sub: Series,
  ref: Series | null,
  maxN: number,
): Pick<ComplexityResult, 'verdict' | 'summary'> {
  if (sub.failure) {
    return {
      verdict: 'inconclusive',
      summary: `Your program failed with ${sub.failure.verdict} at n = ${fmtN(sub.failure.n)}, so its growth could not be measured further.`,
    };
  }
  if (!sub.fit) {
    return {
      verdict: 'inconclusive',
      summary: 'Too few sizes could be measured to fit a growth curve.',
    };
  }
  const grows = (s: Series) =>
    s.fit?.best === 'flat' ? `is ${s.band} at these sizes` : `grows like ${s.band}`;
  const parts = [`Your program ${grows(sub)}`];
  if (sub.fit.localExponent !== null && sub.fit.best !== 'flat') {
    parts[0] += ` (time ×${(2 ** sub.fit.localExponent).toFixed(1)} per doubling of n)`;
  }
  if (ref?.fit) parts.push(`the reference ${grows(ref)}`);
  let sentence = `${parts.join('; ')}.`;
  const tooSlow =
    sub.exceededAt !== null ||
    (sub.projectedMsAtMaxN !== null && sub.projectedMsAtMaxN > sub.cpuLimitMs);
  if (sub.exceededAt !== null) {
    sentence += ` It exceeded the ${fmtMs(sub.cpuLimitMs)} CPU limit at n = ${fmtN(sub.exceededAt)}`;
    sentence +=
      sub.projectedMsAtMaxN !== null
        ? `; projected at the maximum n = ${fmtN(maxN)}: ~${fmtMs(sub.projectedMsAtMaxN)}.`
        : '.';
  } else if (sub.projectedMsAtMaxN !== null) {
    sentence += ` Projected CPU at the maximum n = ${fmtN(maxN)}: ~${fmtMs(sub.projectedMsAtMaxN)} (limit ${fmtMs(sub.cpuLimitMs)}).`;
  } else {
    const last = sub.points.at(-1)!;
    sentence += ` At the maximum n = ${fmtN(maxN)} it used ${fmtMs(last.cpuMs)} CPU (limit ${fmtMs(sub.cpuLimitMs)}).`;
  }
  if (tooSlow) return { verdict: 'too-slow', summary: sentence };
  // Compare classes only when BOTH were measurable ("too fast" has no class to compare).
  if (ref?.fit && sub.fit.best !== 'flat' && ref.fit.best !== 'flat') {
    const subLow = Math.min(...[sub.fit.best, ...sub.fit.ambiguousWith].map(rank));
    const refHigh = Math.max(...[ref.fit.best, ...ref.fit.ambiguousWith].map(rank));
    if (subLow > refHigh) {
      return {
        verdict: 'slower-than-reference',
        summary: `${sentence} It fits the limit, but it is asymptotically slower than the reference.`,
      };
    }
  }
  return { verdict: 'ok', summary: sentence };
}
