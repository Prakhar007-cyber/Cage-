// Unit: the 200-problem bank is well-formed — unique valid slugs, every problem passes the API's
// own validation, tests are generated deterministically, and every statement shows an example.
// (Correctness of expected outputs is proved separately: npm run bank:verify.)
import { describe, expect, it } from 'vitest';
import { allBankProblems } from '../../src/bank/all';
import { LEVELS, toProblemInput } from '../../src/bank/index';
import { problemInput } from '../../src/services/problems';

const built = allBankProblems.map((b) => ({ b, p: toProblemInput(b) }));

describe('problem bank', () => {
  it('has exactly 200 problems with unique slugs', () => {
    expect(allBankProblems).toHaveLength(200);
    expect(new Set(allBankProblems.map((b) => b.slug)).size).toBe(200);
  });

  it('every problem passes the same validation as POST /problems', () => {
    for (const { b, p } of built) expect(() => problemInput.parse(p), b.slug).not.toThrow();
  });

  it(`every problem has ${LEVELS} tests, an example and an editorial`, () => {
    for (const { b, p } of built) {
      expect(p.testcases, b.slug).toHaveLength(LEVELS);
      expect(p.statement, b.slug).toMatch(/Example\nInput:\n[\s\S]+\nOutput:\n/);
      expect(p.editorial.source.length, b.slug).toBeGreaterThan(10);
    }
  });

  it('generates identical tests on every run (seeded per slug)', () => {
    for (const b of allBankProblems.slice(0, 40)) {
      expect(toProblemInput(b).testcases).toEqual(built.find((x) => x.b === b)!.p.testcases);
    }
  });

  it('covers every difficulty and many topics', () => {
    const diffs = new Set(allBankProblems.map((b) => b.difficulty));
    expect([...diffs].sort()).toEqual(['easy', 'hard', 'medium']);
    expect(new Set(allBankProblems.flatMap((b) => b.tags)).size).toBeGreaterThan(30);
  });
});
