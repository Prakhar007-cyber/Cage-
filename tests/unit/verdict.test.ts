// Unit: verdict priority rules, checker modes, timing helpers.
import { describe, expect, it } from 'vitest';
import { classifyRun, overallVerdict } from '../../src/judge/verdict';
import { checkBuiltin, firstDiff } from '../../src/judge/checkers';
import {
  computeCalibration,
  cpuKillSeconds,
  isBorderline,
  median,
  REFERENCE_CPU_MS as C,
  REFERENCE_MEM_MS as M,
} from '../../src/judge/timing';
import type { RunResult } from '../../src/sandbox/protocol';

const run = (o: Partial<RunResult>): RunResult => ({
  id: '1',
  exitCode: 0,
  signal: null,
  cpuMs: 100,
  wallMs: 120,
  memoryKb: 1000,
  cgroupCpuMs: 105,
  oomKilled: false,
  outputExceeded: false,
  wallTimeout: false,
  stdout: '',
  stderr: '',
  ...o,
});
const limits = { cpuMs: 1000, memoryKb: 65536 };

describe('classifyRun', () => {
  it('clean run needs the checker', () => expect(classifyRun(run({}), limits)).toBe('OK'));
  it('spawn failure is IE', () => expect(classifyRun(run({ spawnError: 'x' }), limits)).toBe('IE'));
  it('OLE outranks the kill signal it caused', () =>
    expect(classifyRun(run({ outputExceeded: true, signal: 9, exitCode: null }), limits)).toBe(
      'OLE',
    ));
  it('OOM kill is MLE, not RE', () =>
    expect(classifyRun(run({ oomKilled: true, signal: 9, exitCode: null }), limits)).toBe('MLE'));
  it('RSS over limit is MLE even without OOM', () =>
    expect(classifyRun(run({ memoryKb: 70000 }), limits)).toBe('MLE'));
  it('MLE outranks TLE', () =>
    expect(classifyRun(run({ oomKilled: true, cpuMs: 5000 }), limits)).toBe('MLE'));
  it('CPU over limit is TLE', () => expect(classifyRun(run({ cpuMs: 1001 }), limits)).toBe('TLE'));
  it('SIGXCPU is TLE', () =>
    expect(classifyRun(run({ signal: 24, exitCode: null }), limits)).toBe('TLE'));
  it('wall timeout is TLE', () =>
    expect(classifyRun(run({ wallTimeout: true }), limits)).toBe('TLE'));
  it('signal is RE', () =>
    expect(classifyRun(run({ signal: 11, exitCode: null }), limits)).toBe('RE'));
  it('non-zero exit is RE', () => expect(classifyRun(run({ exitCode: 3 }), limits)).toBe('RE'));
  it('overall = first failing test in order', () =>
    expect(
      overallVerdict([
        { ord: 3, verdict: 'WA' },
        { ord: 2, verdict: 'TLE' },
        { ord: 1, verdict: 'AC' },
      ]),
    ).toBe('TLE'));
  it('overall AC when all pass', () =>
    expect(overallVerdict([{ ord: 1, verdict: 'AC' }])).toBe('AC'));
});

describe('checkers', () => {
  it('exact ignores CRLF and trailing newlines only', () => {
    expect(checkBuiltin({ mode: 'exact' }, '1 2\n3\n', '1 2\r\n3').ok).toBe(true);
    expect(checkBuiltin({ mode: 'exact' }, '1 2\n', '1  2\n').ok).toBe(false);
  });
  it('tokens ignores all whitespace differences', () => {
    expect(checkBuiltin({ mode: 'tokens' }, '1 2\n3\n', ' 1\n2   3 ').ok).toBe(true);
    expect(checkBuiltin({ mode: 'tokens' }, '1 2', '1 2 3').ok).toBe(false);
  });
  it('float accepts absolute or relative error within epsilon', () => {
    const cfg = { mode: 'float' as const, epsilon: 1e-6 };
    expect(checkBuiltin(cfg, '0.3333333', '0.33333335').ok).toBe(true);
    expect(checkBuiltin(cfg, '1000000000', '1000000500').ok).toBe(true);
    expect(checkBuiltin(cfg, '0.5', '0.51').ok).toBe(false);
    expect(checkBuiltin(cfg, 'YES 1.0', 'NO 1.0').ok).toBe(false);
  });
  it('reports the first differing line, truncated', () => {
    expect(firstDiff('a\nb\nc', 'a\nX\nc')).toEqual({ line: 2, expected: 'b', got: 'X' });
    expect(firstDiff('a\nb', 'a')).toEqual({ line: 2, expected: 'b', got: '<end of output>' });
    expect(firstDiff('x', 'y'.repeat(500))!.got.length).toBeLessThan(130);
  });
});

describe('timing', () => {
  it('borderline band is 70%..130%', () => {
    expect(isBorderline(699, 1000)).toBe(false);
    expect(isBorderline(700, 1000)).toBe(true);
    expect(isBorderline(1300, 1000)).toBe(true);
    expect(isBorderline(1301, 1000)).toBe(false);
  });
  it('kill point leaves room to measure borderline runs', () =>
    expect(cpuKillSeconds(1000)).toBeCloseTo(1.5));
  it('median', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 2, 3])).toBe(2.5);
  });
  it('calibration multiplier is clamped and noise is reported', () => {
    const c = computeCalibration([2 * C, 2 * C, 2.1 * C], [2 * M, 1.9 * M, 2 * M]);
    expect(c.multiplier).toBe(2);
    expect(c.noiseCv).toBeGreaterThan(0);
    expect(computeCalibration([10, 10], [10, 10]).multiplier).toBe(0.5);
  });
});
