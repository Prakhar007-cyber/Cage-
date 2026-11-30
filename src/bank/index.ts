/**
 * bank/index.ts — the problem bank: ~200 original, classic-style problems built from compact
 * definitions (statement, input generator, TypeScript solver, Python editorial solution).
 *
 * Correctness by two independent implementations: expected outputs come from the TypeScript
 * solver; `npm run bank:verify` judges every Python editorial in the sandbox against them and
 * a problem only counts as verified if that independent solution is Accepted. Test inputs are
 * generated deterministically (seeded per slug), so the bank is identical on every machine.
 */
import type { ProblemInput } from '../services/problems';

export type Difficulty = 'easy' | 'medium' | 'hard';

export interface BankProblem {
  slug: string;
  title: string;
  difficulty: Difficulty;
  tags: string[];
  /** Task, input format and output format (an example from test 1 is appended automatically). */
  statement: string;
  /** Input for test `level` (0 = tiny ... LEVELS-1 = largest). */
  gen: (r: Rng, level: number) => string;
  /** Reference solver: input text -> expected output text. */
  solve: (input: string) => string;
  /** Independent Python solution, shown as the editorial and used for verification. */
  py: string;
  timeLimitMs?: number;
}

export const LEVELS = 6;

/** Deterministic PRNG (mulberry32), seeded from the slug so tests never change. */
export class Rng {
  private s: number;
  constructor(seed: string) {
    let h = 2166136261;
    for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    this.s = h >>> 0;
  }
  next(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(lo: number, hi: number): number {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  arr(n: number, lo: number, hi: number): number[] {
    return Array.from({ length: n }, () => this.int(lo, hi));
  }
  str(n: number, alphabet = 'abcdefghijklmnopqrstuvwxyz'): string {
    return Array.from({ length: n }, () => alphabet[this.int(0, alphabet.length - 1)]).join('');
  }
  pick<T>(xs: readonly T[]): T {
    return xs[this.int(0, xs.length - 1)]!;
  }
  shuffle<T>(xs: T[]): T[] {
    for (let i = xs.length - 1; i > 0; i--) {
      const j = this.int(0, i);
      [xs[i], xs[j]] = [xs[j]!, xs[i]!];
    }
    return xs;
  }
}

/** Size for a level: 1, ~2 %, ~10 %, ~30 %, ~60 %, max — always at least `min`. */
export function sz(level: number, max: number, min = 1): number {
  const f = [0, 0.02, 0.1, 0.3, 0.6, 1][level] ?? 1;
  return Math.max(min, level === 0 ? min : Math.round(max * f));
}

/** All whitespace-separated tokens as numbers. */
export const ints = (s: string): number[] => s.trim().split(/\s+/).filter(Boolean).map(Number);
export const toks = (s: string): string[] => s.trim().split(/\s+/).filter(Boolean);
/** "n\na1 ... an" -> [a, rest tokens]. */
export function arrIn(s: string): [number[], number[]] {
  const t = ints(s);
  const n = t[0]!;
  return [t.slice(1, 1 + n), t.slice(1 + n)];
}
export const fmtArr = (a: readonly (number | bigint | string)[]) => `${a.length}\n${a.join(' ')}\n`;
export const MOD = 1_000_000_007;
export const MODN = 1_000_000_007n;

/** Turns a bank definition into a problem row (tests generated, expected outputs solved). */
export function toProblemInput(b: BankProblem): ProblemInput & {
  difficulty: Difficulty;
  tags: string[];
  editorial: { language: string; source: string };
} {
  const r = new Rng(b.slug);
  const testcases = Array.from({ length: LEVELS }, (_, level) => {
    const input = b.gen(r, level);
    return { input, expected: `${b.solve(input)}\n` };
  });
  const ex = testcases[0]!;
  const short = (s: string) => (s.length > 600 ? `${s.slice(0, 600)}…` : s);
  return {
    slug: b.slug,
    title: b.title,
    statement: `${b.statement}\n\nExample\nInput:\n${short(ex.input).trimEnd()}\nOutput:\n${short(ex.expected).trimEnd()}`,
    timeLimitMs: b.timeLimitMs ?? 1000,
    memoryLimitMb: 256,
    outputLimitKb: 4096,
    checker: { mode: 'tokens' },
    testcases,
    difficulty: b.difficulty,
    tags: b.tags,
    editorial: { language: 'python', source: b.py },
  };
}

/** Python prelude shared by most editorials: all tokens of stdin in `d`. */
export const PY = 'import sys\nd = sys.stdin.read().split()\n';
/** ... plus `n` and the array `a` for the "n, then n integers" format. */
export const PYA = `${PY}n = int(d[0])\na = list(map(int, d[1:n + 1]))\n`;

/** A decimal string of `n` digits without a leading zero. */
export function digits(r: Rng, n: number): string {
  return String(r.int(1, 9)) + r.str(n - 1, '0123456789');
}

export function modpow(b: bigint, e: bigint, m: bigint): bigint {
  let res = 1n % m;
  b %= m;
  while (e > 0n) {
    if (e & 1n) res = (res * b) % m;
    b = (b * b) % m;
    e >>= 1n;
  }
  return res;
}
