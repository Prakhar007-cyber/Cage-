// Unit: the counterexample search plan walks smallest-first, shrinking lowers one dimension at
// a time with fresh seeds, and "smaller" orders failures sensibly.
import { describe, expect, it } from 'vitest';
import {
  chunks,
  PHASE1_SEEDS,
  phase1Plan,
  shrinkSizePlan,
  shrinkValuePlan,
  SHRINK_SEEDS,
  smaller,
  SIZES,
  VALUE_BOUNDS,
} from '../../src/analysis/search';

describe('search plan', () => {
  it('phase 1 is ordered by size, then value bound', () => {
    const plan = phase1Plan(1000);
    expect(plan).toHaveLength(SIZES.length * VALUE_BOUNDS.length * PHASE1_SEEDS);
    for (let i = 1; i < plan.length; i++) {
      const [a, b] = [plan[i - 1]!, plan[i]!];
      expect(a.n < b.n || (a.n === b.n && a.maxv <= b.maxv)).toBe(true);
    }
  });

  it('phase 1 respects small maxN', () => {
    expect(Math.max(...phase1Plan(4).map((c) => c.n))).toBe(4);
  });

  it('shrinks size first (same value bound), with many fresh seeds', () => {
    const plan = shrinkSizePlan({ n: 5, maxv: 1e9, seed: 2 });
    expect(new Set(plan.map((c) => c.n))).toEqual(new Set([1, 2, 3, 4]));
    expect(plan.every((c) => c.maxv === 1e9 && c.seed >= 1000)).toBe(true);
    expect(plan.filter((c) => c.n === 3)).toHaveLength(SHRINK_SEEDS);
    expect(plan[0]!.n).toBe(1);
  });

  it('then shrinks the value bound at that size', () => {
    const plan = shrinkValuePlan({ n: 3, maxv: 100, seed: 1 });
    expect(new Set(plan.map((c) => c.maxv))).toEqual(new Set([1, 2, 3, 5, 10]));
    expect(plan.every((c) => c.n === 3)).toBe(true);
    expect(shrinkValuePlan({ n: 1, maxv: 1, seed: 1 })).toEqual([]);
  });
});

describe('smaller', () => {
  const f = (n: number, maxv: number, input: string) => ({ c: { n, maxv, seed: 1 }, input });
  it('prefers fewer elements, then smaller values, then shorter text', () => {
    expect(smaller(f(1, 100, 'xxxx'), f(2, 1, 'x'))).toBe(true);
    expect(smaller(f(2, 1, 'xxxx'), f(2, 5, 'x'))).toBe(true);
    expect(smaller(f(2, 1, 'x'), f(2, 1, 'xx'))).toBe(true);
    expect(smaller(f(3, 1, 'x'), null)).toBe(true);
  });
});

it('chunks splits evenly with a remainder', () => {
  expect(chunks([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
});
