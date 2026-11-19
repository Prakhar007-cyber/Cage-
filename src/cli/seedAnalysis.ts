/**
 * seedAnalysis.ts — two demo problems for the analysers, each with an input generator and a
 * reference solution. Their hidden tests are deliberately *realistic-weak* (small n, no
 * all-negative array), which is exactly the gap the analysers exist to expose:
 *   distinct     — a quadratic solution passes every hidden test; the complexity analyser shows
 *                  it would need tens of seconds at the stated maximum n.
 *   max-subarray — Kadane initialised with 0 passes every hidden test; the counterexample finder
 *                  produces the 1-element all-negative input that breaks it.
 */
import type { ProblemInput } from '../services/problems';

/** Shared generator: "n maxv seed" -> n, then n integers in [-maxv, maxv] (maxv 0 = ±1e9). */
export const ARRAY_GENERATOR = `import random, sys
n, maxv, seed = map(int, sys.stdin.read().split())
random.seed(seed)
if maxv <= 0:
    maxv = 10**9
print(n)
print(' '.join(str(random.randint(-maxv, maxv)) for _ in range(n)))
`;

export const DISTINCT_REFERENCE = `import sys
d = sys.stdin.buffer.read().split()
n = int(d[0])
print(len(set(d[1:n + 1])))
`;

export const KADANE_REFERENCE = `import sys
d = sys.stdin.buffer.read().split()
n = int(d[0])
a = list(map(int, d[1:n + 1]))
best = cur = a[0]
for x in a[1:]:
    cur = max(x, cur + x)
    best = max(best, cur)
print(best)
`;

// Deterministic PRNG so the seeded hidden tests are identical on every machine.
function prng(seed: number) {
  let s = seed >>> 0;
  return (lo: number, hi: number) => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return lo + (s % (hi - lo + 1));
  };
}

function distinctTests() {
  const r = prng(7);
  return [5, 50, 300, 1000, 2000, 2000].map((n, i) => {
    const range = i % 2 ? 10 : 1_000_000;
    const a = Array.from({ length: n }, () => r(-range, range));
    return { input: `${n}\n${a.join(' ')}\n`, expected: `${new Set(a).size}\n` };
  });
}

function maxSubarrayTests() {
  const r = prng(11);
  return [5, 8, 40, 200, 1000, 2000].map((n) => {
    const a = Array.from({ length: n }, () => r(-100, 100));
    a[r(0, n - 1)] = r(1, 100); // weak tests: always at least one positive element
    let best = a[0]!;
    let cur = a[0]!;
    for (const x of a.slice(1)) {
      cur = Math.max(x, cur + x);
      best = Math.max(best, cur);
    }
    return { input: `${n}\n${a.join(' ')}\n`, expected: `${best}\n` };
  });
}

export const analysisDemo: ProblemInput[] = [
  {
    slug: 'distinct',
    title: 'Distinct values',
    statement:
      'Read n (1 ≤ n ≤ 200000) and n integers (|a_i| ≤ 1e9). Print how many distinct values there are.',
    timeLimitMs: 1000,
    memoryLimitMb: 128,
    outputLimitKb: 64,
    checker: { mode: 'tokens' },
    testcases: distinctTests(),
    generator: { language: 'python', source: ARRAY_GENERATOR, maxN: 200_000 },
    reference: { language: 'python', source: DISTINCT_REFERENCE },
  },
  {
    slug: 'max-subarray',
    title: 'Maximum subarray sum',
    statement:
      'Read n (1 ≤ n ≤ 200000) and n integers (|a_i| ≤ 1e9). Print the largest sum of a non-empty contiguous subarray.',
    timeLimitMs: 1000,
    memoryLimitMb: 128,
    outputLimitKb: 64,
    checker: { mode: 'tokens' },
    testcases: maxSubarrayTests(),
    generator: { language: 'python', source: ARRAY_GENERATOR, maxN: 200_000 },
    reference: { language: 'python', source: KADANE_REFERENCE },
  },
];
