// Unit: growth-class fitting on synthetic timings (with fixed cost and noise), ambiguity
// reporting, projection, and the size ladder.
import { describe, expect, it } from 'vitest';
import {
  bandLabel,
  fitComplexity,
  project,
  rank,
  sizeLadder,
  type Point,
} from '../../src/analysis/complexity';

// Deterministic ±noise so tests never flake.
function series(sizes: number[], t: (n: number) => number, noise = 0.04): Point[] {
  return sizes.map((n, i) => ({ n, cpuMs: Math.round(t(n) * (1 + noise * Math.sin(i * 2.3))) }));
}
const ladder = sizeLadder(200_000);

describe('fitComplexity', () => {
  it('recognises quadratic growth behind a 20 ms interpreter start-up', () => {
    const pts = series(ladder.slice(0, 7), (n) => 20 + 6e-5 * n * n);
    const fit = fitComplexity(pts)!;
    expect(fit.best).toBe('n2');
    expect(fit.ambiguousWith).not.toContain('n');
    expect(fit.localExponent!).toBeGreaterThan(1.7);
  });

  it('recognises linear growth and does not call it quadratic', () => {
    const fit = fitComplexity(series(ladder, (n) => 15 + 4e-4 * n))!;
    expect(['n', 'nlogn']).toContain(fit.best);
    expect(rank(fit.best)).toBeLessThan(rank('n2'));
  });

  it('reports n vs n log n as ambiguous instead of guessing', () => {
    const fit = fitComplexity(series(ladder, (n) => 10 + 3e-5 * n * Math.log2(n), 0.08))!;
    const band = [fit.best, ...fit.ambiguousWith];
    expect(band).toContain('nlogn');
    expect(band.some((id) => id === 'n' || id === 'n2')).toBe(true);
  });

  it('recognises cubic growth', () => {
    const fit = fitComplexity(series([50, 100, 200, 400, 800], (n) => 18 + 2e-6 * n ** 3))!;
    expect(fit.best).toBe('n3');
  });

  it('calls a flat series flat (noise only)', () => {
    const fit = fitComplexity(ladder.map((n, i) => ({ n, cpuMs: 20 + (i % 3) })))!;
    expect(fit.best).toBe('flat');
    expect(bandLabel(fit)).toBe('too fast to measure growth reliably');
  });

  it('declines to classify when nearly every class fits (signal below noise)', () => {
    const pts = ladder.map((n, i) => ({ n, cpuMs: 2 + (i % 4) * 3 + (n > 100_000 ? 4 : 0) }));
    expect(fitComplexity(pts)!.best).toBe('flat');
  });

  it('fits the signal region: JIT warm-up must not hide O(n²) (measured on Java)', () => {
    // Real measurements of the Java all-pairs max-subarray preset (CPU ms per n).
    const raw =
      '12:31 24:28 49:27 98:28 195:30 391:33 781:52 1563:48 3125:54 6250:76 12500:108 25000:212 50000:616 100000:2281';
    const pts = raw.split(' ').map((s) => {
      const [n, t] = s.split(':').map(Number);
      return { n: n!, cpuMs: t! };
    });
    const fit = fitComplexity(pts)!;
    expect(fit.best).toBe('n2');
    expect(fit.fittedFromN).toBe(12500);
  });

  it('needs at least 3 points', () => {
    expect(
      fitComplexity([
        { n: 1, cpuMs: 5 },
        { n: 2, cpuMs: 9 },
      ]),
    ).toBeNull();
  });
});

describe('projection and labels', () => {
  it('projects a quadratic fit to the maximum n', () => {
    const fit = fitComplexity(series([1000, 2000, 4000, 8000], (n) => 20 + 1e-5 * n * n, 0))!;
    const best = fit.fits.find((f) => f.id === fit.best)!;
    expect(project(best, 200_000)).toBeCloseTo(20 + 1e-5 * 200_000 ** 2, -3);
  });

  it('builds an ordered band label', () => {
    const label = bandLabel({
      best: 'nlogn',
      label: 'O(n log n)',
      ambiguousWith: ['n'],
      fits: [],
      localExponent: 1,
      fittedFromN: null,
    });
    expect(label).toBe('O(n) – O(n log n)');
  });
});

describe('sizeLadder', () => {
  it('doubles up to maxN, ascending and unique', () => {
    const l = sizeLadder(1000, 4);
    expect(l).toEqual([63, 125, 250, 500, 1000]);
    expect(sizeLadder(200_000)[0]).toBe(12);
    expect(sizeLadder(16)).toEqual([1, 2, 4, 8, 16]);
  });
});
