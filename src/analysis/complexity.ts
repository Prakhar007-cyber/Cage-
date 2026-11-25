/**
 * complexity.ts — pure maths for the complexity analyser (no Docker, no DB; unit-tested).
 *
 * Given CPU times measured at growing input sizes, fit t(n) = c + b·f(n) for each candidate
 * growth class f ∈ {log n, n, n log n, n², n³}. c absorbs fixed costs (interpreter start-up,
 * reading the input header), b the per-element cost. The fit is weighted least squares on
 * RELATIVE error (weights 1/t²), so a 2 ms point and a 2 s point count equally — otherwise the
 * largest size alone would decide. The class with the smallest relative error wins; classes
 * within noise of the winner are reported as ambiguous instead of pretending to be certain
 * (O(n) vs O(n log n) over one or two decades of n is genuinely hard to separate).
 */

export interface Point {
  n: number;
  cpuMs: number;
}

export interface Model {
  id: string;
  label: string;
  f: (n: number) => number;
}

export const MODELS: Model[] = [
  { id: 'logn', label: 'O(log n)', f: (n) => Math.log2(Math.max(2, n)) },
  { id: 'n', label: 'O(n)', f: (n) => n },
  { id: 'nlogn', label: 'O(n log n)', f: (n) => n * Math.log2(Math.max(2, n)) },
  { id: 'n2', label: 'O(n²)', f: (n) => n * n },
  { id: 'n3', label: 'O(n³)', f: (n) => n * n * n },
];

export interface ModelFit {
  id: string;
  label: string;
  constantMs: number;
  coefficient: number;
  /** Root-mean-square relative error of the fit (0.05 = 5 %). */
  rmsRelError: number;
}

export interface ComplexityFit {
  /** 'flat' = growth below timing noise over the measured range (too fast to classify). */
  best: string;
  label: string;
  /** Other classes that fit (almost) as well: the honest uncertainty band. */
  ambiguousWith: string[];
  fits: ModelFit[];
  /** Local growth exponent between the two largest sizes (≈1 linear, ≈2 quadratic). */
  localExponent: number | null;
  /** Smallest n used for fitting (the signal region; see fitComplexity). */
  fittedFromN: number | null;
}

/** Below this much growth (ms) across the whole range, timing noise dominates. */
export const FLAT_MS = 8;

export function fitModel(points: Point[], m: Model): ModelFit {
  let sw = 0,
    sf = 0,
    sff = 0,
    st = 0,
    sft = 0;
  for (const p of points) {
    const t = Math.max(p.cpuMs, 1);
    const w = 1 / (t * t);
    const f = m.f(p.n);
    sw += w;
    sf += w * f;
    sff += w * f * f;
    st += w * t;
    sft += w * f * t;
  }
  const det = sw * sff - sf * sf;
  let b = det !== 0 ? (sw * sft - sf * st) / det : 0;
  let c = det !== 0 ? (sff * st - sf * sft) / det : 0;
  // Fixed cost cannot be negative: refit through the origin.
  if (c < 0) {
    c = 0;
    b = sft / sff;
  }
  if (!(b > 0) || !Number.isFinite(b))
    return { ...meta(m), constantMs: c, coefficient: 0, rmsRelError: Infinity };
  let sq = 0;
  for (const p of points) {
    const t = Math.max(p.cpuMs, 1);
    sq += ((c + b * m.f(p.n) - t) / t) ** 2;
  }
  return { ...meta(m), constantMs: c, coefficient: b, rmsRelError: Math.sqrt(sq / points.length) };
}

const meta = (m: Model) => ({ id: m.id, label: m.label });

const FLAT_LABEL = 'too fast to measure growth reliably';
const FLAT: ComplexityFit = {
  best: 'flat',
  label: FLAT_LABEL,
  ambiguousWith: [],
  fits: [],
  localExponent: null,
  fittedFromN: null,
};
/** A band of best + 3 more classes (4 of 5) carries no information. */
const MAX_AMBIGUOUS = 3;

/** A point is in the signal region when its CPU time is at least this multiple of the floor. */
export const SIGNAL_FACTOR = 4;

/**
 * Small sizes mostly measure start-up (interpreter, JVM, input header), and for JIT runtimes
 * the cost PER STEP also falls as n grows (interpreted → compiled), which flattens the curve.
 * Measured on Java: an O(n²) loop read 27–54 ms over a 250× range of n before growing ×2, ×2.9,
 * ×3.7 per doubling, and fitting every point called it O(n). So when at least 3 points are
 * ≥ SIGNAL_FACTOR × the floor, only those are fitted; otherwise all points are.
 */
export function signalRegion(pts: Point[]): Point[] {
  const floor = Math.max(1, Math.min(...pts.map((p) => p.cpuMs)));
  const signal = pts.filter((p) => p.cpuMs >= Math.max(SIGNAL_FACTOR * floor, floor + FLAT_MS));
  return signal.length >= 3 ? signal : pts;
}

export function fitComplexity(points: Point[]): ComplexityFit | null {
  const all = [...points].sort((a, b) => a.n - b.n);
  if (all.length < 3) return null;
  const times = all.map((p) => p.cpuMs);
  const growth = Math.max(...times) - Math.min(...times);
  if (growth < FLAT_MS) return FLAT;
  const pts = signalRegion(all);
  const last = pts.at(-1)!;
  const prev = pts.at(-2)!;
  const fits = MODELS.map((m) => fitModel(pts, m)).sort((a, b) => a.rmsRelError - b.rmsRelError);
  const best = fits[0]!;
  // Within noise of the winner: CPU-time noise is a few percent (docs/stability-7.md).
  const tolerance = Math.max(best.rmsRelError * 1.35, best.rmsRelError + 0.03);
  const ambiguousWith = fits
    .slice(1)
    .filter((f) => f.rmsRelError <= tolerance)
    .map((f) => f.id);
  // Almost every class fits equally well: the signal is below timing noise. Saying so beats
  // printing "O(log n) – O(n³)" (or worse, a confident single guess).
  if (ambiguousWith.length >= MAX_AMBIGUOUS) return { ...FLAT, fits };
  const c = best.constantMs;
  const localExponent =
    last.cpuMs - c > 2 && prev.cpuMs - c > 2
      ? Math.log((last.cpuMs - c) / (prev.cpuMs - c)) / Math.log(last.n / prev.n)
      : null;
  return {
    best: best.id,
    label: best.label,
    ambiguousWith,
    fits,
    localExponent,
    fittedFromN: pts[0]!.n,
  };
}

export function modelById(id: string): Model | undefined {
  return MODELS.find((m) => m.id === id);
}

/** Predicted CPU time at size n under a fitted model. */
export function project(fit: ModelFit, n: number): number {
  const m = modelById(fit.id);
  return m ? fit.constantMs + fit.coefficient * m.f(n) : NaN;
}

/** Growth-class order used to compare a submission with the reference. */
export function rank(id: string): number {
  return id === 'flat' ? -1 : MODELS.findIndex((m) => m.id === id);
}

/** Display label covering the ambiguity band, e.g. "O(n) – O(n log n)". */
export function bandLabel(fit: ComplexityFit): string {
  if (fit.best === 'flat') return FLAT_LABEL;
  const ids = [fit.best, ...fit.ambiguousWith].sort((a, b) => rank(a) - rank(b));
  const lo = modelById(ids[0]!)!.label;
  const hi = modelById(ids.at(-1)!)!.label;
  return lo === hi ? lo : `${lo} – ${hi}`;
}

/**
 * Input sizes: doubling from maxN/2^steps up to maxN (at least 1), ascending, unique. Starting
 * low matters: a cubic program may exceed the limit after a few doublings, and it still needs
 * enough points below the limit to be fitted.
 */
export function sizeLadder(maxN: number, steps = 14): number[] {
  const out = new Set<number>();
  for (let k = steps; k >= 0; k--) out.add(Math.max(1, Math.round(maxN / 2 ** k)));
  return [...out].sort((a, b) => a - b);
}
