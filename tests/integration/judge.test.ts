// Integration: every verdict (AC, WA, TLE, MLE, RE, CE, OLE) for every language, on real Docker.
import { describe, expect, it } from 'vitest';
import { judge, type ProblemSpec } from '../../src/judge/judge';
import { coldProvider } from '../../src/sandbox/sandbox';

const problem: ProblemSpec = {
  timeLimitMs: 1000,
  memoryLimitMb: 64,
  outputLimitKb: 64,
  checker: { mode: 'tokens' },
  testcases: [
    { ord: 1, input: '1 2\n', expected: '3\n' },
    { ord: 2, input: '10 20\n', expected: '30\n' },
    { ord: 3, input: '-5 5\n', expected: '0\n' },
  ],
};

const opts = {
  provider: coldProvider,
  earlyStop: true,
  batchSize: 5,
  borderlineRerun: true,
  machineMultiplier: 1,
};

const programs: Record<string, Record<string, string>> = {
  cpp: {
    AC: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a+b<<"\\n";}',
    WA: '#include <iostream>\nint main(){long long a,b;std::cin>>a>>b;std::cout<<a-b<<"\\n";}',
    TLE: 'int main(){volatile unsigned long x=0;for(;;)x++;}',
    MLE: '#include <vector>\n#include <cstdio>\nint main(){std::vector<char> v(400u<<20, 1);printf("%d",v[12345]);}',
    RE: '#include <cstdio>\nint main(){volatile int *p=nullptr;*p=1;return 0;}',
    CE: 'int main(){ this is not c++ }',
    OLE: '#include <cstdio>\nint main(){for(;;)puts("spam spam spam spam");}',
  },
  python: {
    AC: 'a,b=map(int,input().split())\nprint(a+b)',
    WA: 'a,b=map(int,input().split())\nprint(a*b+1)',
    TLE: 'while True:\n    pass',
    MLE: 'x = bytearray(400 * 1024 * 1024)\nprint(len(x))',
    RE: 'raise ValueError("boom")',
    OLE: 'while True:\n    print("spam spam spam spam")',
  },
  javascript: {
    AC: 'const [a,b]=require("fs").readFileSync(0,"utf8").trim().split(/\\s+/).map(Number);console.log(a+b);',
    WA: 'console.log(42);',
    TLE: 'for(;;){}',
    MLE: 'const a=[];for(;;){a.push(new Array(1e6).fill(7));}',
    RE: 'throw new Error("boom");',
    OLE: 'for(;;)process.stdout.write("spam spam spam spam\\n".repeat(100));',
  },
};

describe.each(Object.keys(programs))('judge %s', (lang) => {
  for (const [expected, source] of Object.entries(programs[lang]!)) {
    it(`gives ${expected}`, async () => {
      const out = await judge(lang, source, problem, opts);
      expect(out.verdict, JSON.stringify(out.results[0] ?? out.compileOutput)).toBe(expected);
      if (expected === 'AC') expect(out.results).toHaveLength(3);
      // early stop: nothing is reported after the first failing test
      else if (expected !== 'CE') expect(out.results.at(-1)?.verdict).toBe(expected);
      if (expected === 'CE') expect(out.compileOutput).toMatch(/main\.cpp/);
    });
  }
});

describe('custom checker', () => {
  it('runs the checker in a sandbox and accepts any valid answer', async () => {
    const checker = [
      'import sys',
      'inp, exp, out = (open(p).read().split() for p in sys.argv[1:4])',
      'a, b = map(int, inp)',
      'ok = len(out) == 1 and int(out[0]) == a + b',
      'print("sum ok" if ok else "bad sum")',
      'sys.exit(0 if ok else 1)',
    ].join('\n');
    const p: ProblemSpec = {
      ...problem,
      checker: { mode: 'custom', language: 'python', source: checker },
    };
    const ac = await judge('python', 'a,b=map(int,input().split())\nprint(a+b)', p, opts);
    expect(ac.verdict).toBe('AC');
    const wa = await judge('python', 'print(7)', p, opts);
    expect(wa.verdict).toBe('WA');
    expect(wa.results[0]?.detail.check?.message).toBe('bad sum');
  });
});
