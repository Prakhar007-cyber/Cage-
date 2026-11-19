/**
 * search.ts — pure search plan for the counterexample finder (unit-tested).
 *
 * Shrinking happens in the GENERATOR's parameter space, not on input text: a case is
 * (n, maxv, seed) and the generator turns it into a valid input. Smaller n and smaller value
 * bounds give smaller inputs, and every candidate is valid by construction — mutating text
 * directly (deleting tokens) would break formats like "n, then n numbers".
 *
 * Phase 1 walks (n, maxv) from smallest to largest with a few seeds each and stops at the first
 * failure. Shrinking then minimises one dimension at a time, like delta debugging: step A keeps
 * the failing value bound and tries every smaller n with many seeds (some bugs need a lucky draw,
 * e.g. an int overflow needs three large values); step B keeps that n and lowers the value bound.
 */

export interface Case {
  n: number;
  maxv: number;
  seed: number;
}

export const SIZES = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 30];
export const VALUE_BOUNDS = [1, 2, 3, 5, 10, 100, 1_000_000_000];
export const PHASE1_SEEDS = 2;
export function phase1Plan(maxN: number): Case[] {
  const plan: Case[] = [];
  for (const n of SIZES.filter((s) => s <= maxN)) {
    for (const maxv of VALUE_BOUNDS) {
      for (let s = 1; s <= PHASE1_SEEDS; s++) plan.push({ n, maxv, seed: s });
    }
  }
  return plan;
}

/** Seeds per candidate during shrinking: failures that need a lucky draw still get found. */
export const SHRINK_SEEDS = 30;

/** Step A: same value bound, every smaller size (smallest first). */
export function shrinkSizePlan(found: Case): Case[] {
  return SIZES.filter((n) => n < found.n).flatMap((n) => seeds({ n, maxv: found.maxv }));
}

/** Step B: same size, every smaller value bound (smallest first). */
export function shrinkValuePlan(found: Case): Case[] {
  return VALUE_BOUNDS.filter((v) => v < found.maxv).flatMap((maxv) => seeds({ n: found.n, maxv }));
}

const seeds = (c: Omit<Case, 'seed'>): Case[] =>
  Array.from({ length: SHRINK_SEEDS }, (_, s) => ({ ...c, seed: 1000 + s }));

/** Is failing case a "smaller" counterexample than b? Size first, then values, then text. */
export function smaller(
  a: { c: Case; input: string },
  b: { c: Case; input: string } | null,
): boolean {
  if (!b) return true;
  if (a.c.n !== b.c.n) return a.c.n < b.c.n;
  if (a.c.maxv !== b.c.maxv) return a.c.maxv < b.c.maxv;
  return a.input.length < b.input.length;
}

export function chunks<T>(xs: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += size) out.push(xs.slice(i, i + size));
  return out;
}
