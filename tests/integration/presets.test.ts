// Integration (real Docker): every dashboard preset for the analyser demo problems that is
// labelled "AC…" really is Accepted on the seeded hidden tests, in every language that has one.
// That is the whole point of those presets: accepted by the judge, flawed in a way only the
// analysers reveal (checked by tests/integration/analysis.test.ts and docs/analysis-results.md).
import { describe, expect, it } from 'vitest';
import { presetsFor } from '../../dashboard/presets.js';
import { analysisDemo } from '../../src/cli/seedAnalysis';
import { checkerSchema } from '../../src/judge/checkers';
import { judge } from '../../src/judge/judge';
import { LANGUAGES } from '../../src/languages';
import { coldProvider } from '../../src/sandbox/sandbox';

const cases = analysisDemo.flatMap((p) =>
  Object.keys(LANGUAGES).flatMap((lang) =>
    Object.entries(presetsFor(p.slug, lang))
      .filter(([label]) => label.startsWith('AC'))
      .map(([label, source]) => ({ slug: p.slug, lang, label, source })),
  ),
);

describe('analyser demo presets', () => {
  it('cover Java, Go and Rust as well as Python and C++', () => {
    const langs = new Set(cases.map((c) => c.lang));
    for (const l of ['python', 'cpp', 'java', 'go', 'rust']) expect(langs).toContain(l);
  });

  it.concurrent.each(cases.map((c) => [`${c.slug} ${c.lang}: ${c.label}`, c] as const))(
    '%s is accepted',
    async (_name, c) => {
      const p = analysisDemo.find((x) => x.slug === c.slug)!;
      const out = await judge(
        c.lang,
        c.source,
        {
          timeLimitMs: p.timeLimitMs,
          memoryLimitMb: p.memoryLimitMb,
          outputLimitKb: p.outputLimitKb,
          checker: checkerSchema.parse(p.checker),
          testcases: p.testcases.map((t, i) => ({ ord: i + 1, ...t })),
        },
        {
          provider: coldProvider,
          earlyStop: true,
          batchSize: 5,
          borderlineRerun: true,
          machineMultiplier: 1,
        },
      );
      expect(out.verdict, JSON.stringify(out.compileOutput ?? out.results.at(-1))).toBe('AC');
    },
    180_000,
  );
});
