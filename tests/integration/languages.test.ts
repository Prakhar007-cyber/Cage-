// Integration (real Docker): Java, Go, C# and Rust each produce AC, WA, TLE, MLE, RE and CE under
// the full hardening (custom seccomp, read-only root, no network, random uid, pids/memory limits).
import { describe, expect, it } from 'vitest';
import { judge, type ProblemSpec } from '../../src/judge/judge';
import { coldProvider } from '../../src/sandbox/sandbox';
import { newLanguagePrograms } from '../fixtures/languagePrograms';

const problem: ProblemSpec = {
  timeLimitMs: 1000,
  memoryLimitMb: 64,
  outputLimitKb: 64,
  checker: { mode: 'tokens' },
  testcases: [
    { ord: 1, input: '1 2\n', expected: '3\n' },
    { ord: 2, input: '10 20\n', expected: '30\n' },
  ],
};
const opts = {
  provider: coldProvider,
  earlyStop: true,
  batchSize: 5,
  borderlineRerun: false,
  machineMultiplier: 1,
};

describe.each(Object.keys(newLanguagePrograms))('judge %s', (lang) => {
  it.concurrent.each(Object.entries(newLanguagePrograms[lang]!))(
    'gives %s',
    async (expected, source) => {
      const out = await judge(lang, source, problem, opts);
      expect(out.verdict, JSON.stringify(out.results.at(-1) ?? out.compileOutput)).toBe(expected);
      if (expected === 'AC') expect(out.results).toHaveLength(2);
      // Runtime noise must never reach stdout (Mono once printed a scheduler warning there).
      if (expected === 'WA') expect(out.results[0]?.detail.check?.diff?.got).toBe('42');
      if (expected === 'CE') expect(out.compileOutput).toBeTruthy();
    },
    120_000,
  );
});
