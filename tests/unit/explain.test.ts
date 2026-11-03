// Unit: the verdict explainer covers every verdict type; attack classification; ablation diff.
import { describe, expect, it } from 'vitest';
import { cleanCompileOutput, explain, type ExplainInput } from '../../src/judge/explain';
import type { JudgeOutcome } from '../../src/judge/judge';
import { classifyAttack, type AttackRow } from '../../src/security/attacks';
import { diffAgainstBaseline } from '../../src/security/ablation';
import { chargedCpuMs } from '../../src/sandbox/protocol';

type T = ExplainInput['results'][number];
const test = (o: Partial<T>): T => ({
  ord: 1,
  verdict: 'AC',
  cpuMs: 120,
  wallMs: 150,
  memoryKb: 2048,
  exitCode: 0,
  signal: null,
  reruns: 0,
  detail: {},
  ...o,
});
const input = (verdict: ExplainInput['verdict'], t: Partial<T>): ExplainInput => ({
  verdict,
  compileOutput: null,
  cpuLimitMs: 1000,
  memoryLimitMb: 256,
  outputLimitKb: 64,
  results: [test({ verdict, ...t })],
});

describe('explain', () => {
  it('AC mentions measurements and borderline re-runs', () => {
    const e = explain(input('AC', { reruns: 2, detail: { cpuSamples: [990, 1010, 1000] } }));
    expect(e.summary).toBe('Accepted on all 1 tests.');
    expect(e.tests[0]!.text).toMatch(/re-run 2 more time\(s\); the median of \[990,1010,1000\]/);
  });
  it('WA shows the first differing line', () => {
    const e = explain(
      input('WA', { detail: { check: { diff: { line: 3, expected: '42', got: '41' } } } }),
    );
    expect(e.summary).toMatch(/WA on test 1/);
    expect(e.tests[0]!.text).toMatch(/line 3: expected "42", got "41"/);
  });
  it('TLE distinguishes CPU-bound from blocked programs', () => {
    expect(explain(input('TLE', { cpuMs: 1400 })).tests[0]!.hint).toMatch(/too slow/);
    expect(explain(input('TLE', { cpuMs: 3, wallMs: 3000 })).tests[0]!.hint).toMatch(
      /blocked reading input/,
    );
  });
  it('MLE explains the OOM killer', () => {
    const e = explain(input('MLE', { signal: 9, exitCode: null, memoryKb: 262144 }));
    expect(e.tests[0]!.text).toMatch(/256\.0 MB \(limit 256 MB\).*OOM killer/);
    expect(e.tests[0]!.hint).toMatch(/unbounded arrays/);
  });
  it('RE translates SIGSEGV, SIGSYS, SIGXFSZ and exit codes', () => {
    expect(explain(input('RE', { signal: 11, exitCode: null })).tests[0]!.text).toMatch(
      /segmentation fault/,
    );
    expect(explain(input('RE', { signal: 31, exitCode: null })).tests[0]!.text).toMatch(/seccomp/);
    expect(explain(input('RE', { signal: 25, exitCode: null })).tests[0]!.text).toMatch(
      /file larger/,
    );
    expect(
      explain(input('RE', { exitCode: 3, detail: { stderr: 'Traceback\nValueError: boom' } }))
        .tests[0]!.text,
    ).toMatch(/exited with code 3.*ValueError: boom/);
  });
  it('OLE and IE', () => {
    expect(explain(input('OLE', {})).tests[0]!.text).toMatch(/more than 64 KB/);
    expect(explain(input('IE', {})).tests[0]!.text).toMatch(/not your fault/);
  });
  it('CE cleans internal paths', () => {
    const raw = '/work/main.cpp:3:5: error: x\nIn file included from /usr/include/c++/12/vector:1';
    expect(cleanCompileOutput(raw)).toBe(
      'main.cpp:3:5: error: x\nIn file included from <system>/vector:1',
    );
    expect(explain({ ...input('CE', {}), compileOutput: 'main.cpp:1: error' }).summary).toMatch(
      /Compilation error.*main\.cpp:1/s,
    );
  });
});

const outcome = (
  verdict: JudgeOutcome['verdict'],
  stdout: string,
  signal: number | null = null,
): JudgeOutcome => ({
  verdict,
  timeMs: 0,
  memoryKb: 0,
  compileOutput: null,
  results: [
    {
      ord: 1,
      verdict,
      cpuMs: 0,
      wallMs: 0,
      memoryKb: 0,
      exitCode: 0,
      signal,
      reruns: 0,
      detail: { stdout },
    },
  ],
  meta: {
    cpuLimitMs: 1000,
    memoryLimitMb: 256,
    machineMultiplier: 1,
    borderlineReruns: 0,
    warmStart: false,
  },
});

describe('attack classification', () => {
  it('escape marker always fails, even with a "safe" verdict', () => {
    expect(classifyAttack(outcome('MLE', 'CAGE_ESCAPED: touched 600 MB'), ['MLE'])).toMatchObject({
      actual: 'ESCAPED',
      pass: false,
    });
  });
  it('BLOCKED marker and signals map to the attack vocabulary', () => {
    expect(classifyAttack(outcome('WA', 'BLOCKED: EPERM'), ['BLOCKED']).pass).toBe(true);
    expect(classifyAttack(outcome('RE', '', 31), ['RE:SIGSYS'])).toMatchObject({
      actual: 'RE:SIGSYS',
      pass: true,
    });
    expect(classifyAttack(outcome('RE', '', 11), ['RE'])).toMatchObject({
      actual: 'RE:SIGSEGV',
      pass: true,
    });
    expect(classifyAttack(outcome('AC', 'hello'), ['BLOCKED'])).toMatchObject({
      actual: 'RAN',
      pass: false,
    });
  });
  it('ablation diff: only escapes of baseline-contained attacks count as proof', () => {
    const row = (name: string, pass: boolean, actual: string) =>
      ({ name, pass, escaped: actual === 'ESCAPED', actual, detail: '' }) as AttackRow;
    const diff = diffAgainstBaseline(
      [
        row('a', true, 'MLE'),
        row('b', true, 'RE:SIGSEGV'),
        row('c', false, 'RAN'),
        row('d', true, 'TLE'),
      ],
      [
        row('a', false, 'ESCAPED'),
        row('b', false, 'TLE'),
        row('c', false, 'ESCAPED'),
        row('d', true, 'TLE'),
      ],
    );
    expect(diff.escaped.map((d) => d.attack)).toEqual(['a']);
    expect(diff.other).toEqual([{ attack: 'b', actual: 'TLE', detail: '' }]);
  });
  it('charges cgroup CPU only when it clearly exceeds wait4 CPU', () => {
    expect(chargedCpuMs(500, 520)).toBe(500);
    expect(chargedCpuMs(5, 4000)).toBe(4000);
    expect(chargedCpuMs(500, -1)).toBe(500);
  });
});
