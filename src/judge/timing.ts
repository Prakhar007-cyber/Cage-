/**
 * timing.ts — fair time limits.
 *
 * - Judge on CPU time (user + system from wait4), not wall time: a noisy neighbour steals wall
 *   time, not CPU time. Wall time is only a backstop for programs that sleep or block.
 * - Per-machine multiplier from `cage calibrate`: limits are written for a reference speed, and
 *   a slower machine gets proportionally more time, so TLE means the same thing everywhere.
 * - Borderline re-run: if CPU time lands within 70–130 % of the limit, re-run and take the median.
 */
import type { Db } from '../db';
import type { Language } from '../languages';

export const BORDERLINE_LOW = 0.7;
export const BORDERLINE_HIGH = 1.3;
export const BORDERLINE_SAMPLES = 3;
/** Median CPU times of reference/cpu.cpp and mem.cpp on the reference machine (the dev laptop,
 *  Docker Desktop, measured with `cage calibrate --runs 9` on an idle machine). */
export const REFERENCE_CPU_MS = 674;
export const REFERENCE_MEM_MS = 228;

export function effectiveCpuLimitMs(problemMs: number, lang: Language, machineMultiplier: number) {
  return Math.round(problemMs * lang.timeMultiplier * machineMultiplier);
}

/** Kill point is above the limit so borderline runs can still be measured, then re-run. */
export function cpuKillSeconds(limitMs: number): number {
  return (limitMs * BORDERLINE_HIGH) / 1000 + 0.2;
}

export function wallLimitSeconds(limitMs: number): number {
  return (limitMs * 2) / 1000 + 1;
}

export function isBorderline(cpuMs: number, limitMs: number): boolean {
  return cpuMs >= limitMs * BORDERLINE_LOW && cpuMs <= limitMs * BORDERLINE_HIGH;
}

export function median(xs: number[]): number {
  if (xs.length === 0) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function stddev(xs: number[]): number {
  if (xs.length < 2) return 0;
  const m = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, b) => a + (b - m) ** 2, 0) / (xs.length - 1));
}

/** Machine multiplier = geometric mean of (measured / reference) for the CPU and memory probes. */
export function computeCalibration(cpuSamples: number[], memSamples: number[]) {
  const cpu = median(cpuSamples) / REFERENCE_CPU_MS;
  const mem = median(memSamples) / REFERENCE_MEM_MS;
  const raw = Math.sqrt(cpu * mem);
  const multiplier = Math.min(4, Math.max(0.5, Math.round(raw * 100) / 100));
  const cv = (xs: number[]) => stddev(xs) / (median(xs) || 1);
  const noiseCv = Math.max(cv(cpuSamples), cv(memSamples));
  return { multiplier, noiseCv, cpuRatio: cpu, memRatio: mem };
}

export async function loadMachineMultiplier(db: Db, host: string): Promise<number> {
  const r = await db.query<{ multiplier: number }>(
    'SELECT multiplier FROM calibration WHERE host = $1',
    [host],
  );
  return r.rows[0]?.multiplier ?? 1;
}
