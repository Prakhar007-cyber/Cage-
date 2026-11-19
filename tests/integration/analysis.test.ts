// Integration (real Docker): the complexity analyser tells a quadratic solution from a linear
// one, and the counterexample finder shrinks the classic Kadane bug to a 1-element input and
// finds nothing wrong with a correct solution.
import { describe, expect, it } from 'vitest';
import { runComplexity, type AnalysisContext } from '../../src/analysis/runComplexity';
import { runCounterexample } from '../../src/analysis/runCounterexample';
import { analysisDemo } from '../../src/cli/seedAnalysis';
import { checkerSchema } from '../../src/judge/checkers';
import { coldProvider } from '../../src/sandbox/sandbox';
import { KADANE_ZERO_BUG, QUADRATIC_DISTINCT } from '../fixtures/analysisSamples';

function ctx(slug: string, language: string, source: string): AnalysisContext {
  const p = analysisDemo.find((x) => x.slug === slug)!;
  return {
    submission: { language, source },
    problem: {
      timeLimitMs: p.timeLimitMs,
      memoryLimitMb: p.memoryLimitMb,
      outputLimitKb: p.outputLimitKb,
      checker: checkerSchema.parse(p.checker),
      testcases: [],
    },
    generator: p.generator!,
    reference: p.reference!,
    provider: coldProvider,
    machineMultiplier: 1,
    label: 'analysis-test',
  };
}

describe('complexity analyser', () => {
  it('flags a quadratic solution and projects it past the limit', async () => {
    const r = await runComplexity(ctx('distinct', 'python', QUADRATIC_DISTINCT));
    expect(r.submission.fit?.best).toBe('n2');
    expect(r.verdict).toBe('too-slow');
    expect(r.submission.exceededAt).not.toBeNull();
    expect(r.submission.projectedMsAtMaxN!).toBeGreaterThan(10 * r.submission.cpuLimitMs);
    // the reference (set) is measured on the same inputs and is not quadratic
    expect(['n', 'nlogn', 'logn', 'flat']).toContain(r.reference?.fit?.best);
  }, 300_000);
});

describe('counterexample finder', () => {
  it('shrinks the Kadane zero-initialisation bug to n = 1', async () => {
    const r = await runCounterexample(ctx('max-subarray', 'python', KADANE_ZERO_BUG));
    expect(r.found).toBe(true);
    expect(r.failure).toMatchObject({ kind: 'WA', n: 1 });
    expect(Number(r.failure!.expected.trim())).toBeLessThan(0);
    expect(r.failure!.got.trim()).toBe('0');
  }, 300_000);

  it('finds nothing for a correct solution', async () => {
    const p = analysisDemo.find((x) => x.slug === 'max-subarray')!;
    const r = await runCounterexample(ctx('max-subarray', 'python', p.reference!.source));
    expect(r.found).toBe(false);
    expect(r.testsRun).toBeGreaterThan(100);
  }, 300_000);
});
