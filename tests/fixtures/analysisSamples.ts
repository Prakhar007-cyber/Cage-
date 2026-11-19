// Sample programs with KNOWN ground truth, shared by the analyser tests, the evaluation script
// (scripts/analysisEval.ts) and nothing else. Complexity samples state their true growth class;
// counterexample samples state whether they are buggy and the smallest n that exposes the bug.

export interface ComplexitySample {
  name: string;
  problem: 'distinct' | 'max-subarray';
  language: 'python' | 'cpp' | 'javascript';
  truth: 'n' | 'nlogn' | 'n2' | 'n3';
  source: string;
}

export interface CounterexampleSample {
  name: string;
  problem: 'distinct' | 'max-subarray';
  language: 'python' | 'cpp' | 'javascript';
  buggy: boolean;
  /** Smallest n on which the bug can show (null for correct programs). */
  minimalN: number | null;
  source: string;
}

const PY_READ = `import sys
d = sys.stdin.buffer.read().split()
n = int(d[0])
a = list(map(int, d[1:n + 1]))
`;
const CPP_READ = `#include <bits/stdc++.h>
using namespace std;
int main() {
  int n; scanf("%d", &n);
  vector<long long> a(n);
  for (auto &x : a) scanf("%lld", &x);
`;
const JS_READ = `const d = require('fs').readFileSync(0, 'utf8').trim().split(/\\s+/).map(Number);
const n = d[0], a = d.slice(1, n + 1);
`;

export const QUADRATIC_DISTINCT = `${PY_READ}seen = []
for x in a:
    if x not in seen:
        seen.append(x)
print(len(seen))
`;

export const KADANE_ZERO_BUG = `${PY_READ}best = cur = 0
for x in a:
    cur = max(0, cur + x)
    best = max(best, cur)
print(best)
`;

export const complexitySamples: ComplexitySample[] = [
  { name: 'distinct: Python set', problem: 'distinct', language: 'python', truth: 'n', source: `${PY_READ}print(len(set(a)))\n` },
  { name: 'distinct: Python sort + scan', problem: 'distinct', language: 'python', truth: 'nlogn', source: `${PY_READ}a.sort()\nprint(1 + sum(1 for i in range(1, n) if a[i] != a[i - 1]))\n` },
  { name: 'distinct: Python list membership', problem: 'distinct', language: 'python', truth: 'n2', source: QUADRATIC_DISTINCT },
  { name: 'distinct: C++ sort + unique', problem: 'distinct', language: 'cpp', truth: 'nlogn', source: `${CPP_READ}  sort(a.begin(), a.end());\n  printf("%d\\n", (int)(unique(a.begin(), a.end()) - a.begin()));\n}\n` },
  { name: 'distinct: C++ nested loops', problem: 'distinct', language: 'cpp', truth: 'n2', source: `${CPP_READ}  int c = 0;\n  for (int i = 0; i < n; i++) { bool dup = false; for (int j = 0; j < i; j++) if (a[j] == a[i]) { dup = true; break; } if (!dup) c++; }\n  printf("%d\\n", c);\n}\n` },
  { name: 'distinct: JS Set', problem: 'distinct', language: 'javascript', truth: 'n', source: `${JS_READ}console.log(new Set(a).size);\n` },
  { name: 'max-subarray: Python Kadane', problem: 'max-subarray', language: 'python', truth: 'n', source: `${PY_READ}best = cur = a[0]\nfor x in a[1:]:\n    cur = max(x, cur + x)\n    best = max(best, cur)\nprint(best)\n` },
  { name: 'max-subarray: Python all pairs', problem: 'max-subarray', language: 'python', truth: 'n2', source: `${PY_READ}best = a[0]\nfor i in range(n):\n    s = 0\n    for j in range(i, n):\n        s += a[j]\n        if s > best: best = s\nprint(best)\n` },
  { name: 'max-subarray: Python all triples', problem: 'max-subarray', language: 'python', truth: 'n3', source: `${PY_READ}best = a[0]\nfor i in range(n):\n    for j in range(i, n):\n        s = 0\n        for k in range(i, j + 1):\n            s += a[k]\n        if s > best: best = s\nprint(best)\n` },
  { name: 'max-subarray: C++ Kadane', problem: 'max-subarray', language: 'cpp', truth: 'n', source: `${CPP_READ}  long long best = a[0], cur = a[0];\n  for (int i = 1; i < n; i++) { cur = max(a[i], cur + a[i]); best = max(best, cur); }\n  printf("%lld\\n", best);\n}\n` },
  { name: 'max-subarray: C++ all pairs', problem: 'max-subarray', language: 'cpp', truth: 'n2', source: `${CPP_READ}  long long best = a[0];\n  for (int i = 0; i < n; i++) { long long s = 0; for (int j = i; j < n; j++) { s += a[j]; best = max(best, s); } }\n  printf("%lld\\n", best);\n}\n` },
  { name: 'max-subarray: JS all pairs', problem: 'max-subarray', language: 'javascript', truth: 'n2', source: `${JS_READ}let best = a[0];\nfor (let i = 0; i < n; i++) { let s = 0; for (let j = i; j < n; j++) { s += a[j]; if (s > best) best = s; } }\nconsole.log(best);\n` },
]; // prettier-ignore

export const counterexampleSamples: CounterexampleSample[] = [
  { name: 'Kadane starting from 0 (Python)', problem: 'max-subarray', language: 'python', buggy: true, minimalN: 1, source: KADANE_ZERO_BUG },
  { name: 'Kadane starting from 0 (JS)', problem: 'max-subarray', language: 'javascript', buggy: true, minimalN: 1, source: `${JS_READ}let best = 0, cur = 0;\nfor (const x of a) { cur = Math.max(0, cur + x); best = Math.max(best, cur); }\nconsole.log(best);\n` },
  { name: 'Prints the max element (Python)', problem: 'max-subarray', language: 'python', buggy: true, minimalN: 2, source: `${PY_READ}print(max(a))\n` },
  { name: 'Ignores the last element (Python)', problem: 'max-subarray', language: 'python', buggy: true, minimalN: 2, source: `${PY_READ}best = cur = a[0]\nfor x in a[1:n - 1]:\n    cur = max(x, cur + x)\n    best = max(best, cur)\nprint(best)\n` },
  { name: '32-bit int overflow (C++)', problem: 'max-subarray', language: 'cpp', buggy: true, minimalN: 3, source: `#include <bits/stdc++.h>\nint main() {\n  int n; scanf("%d", &n);\n  std::vector<int> a(n);\n  for (auto &x : a) scanf("%d", &x);\n  int best = a[0], cur = a[0];\n  for (int i = 1; i < n; i++) { cur = std::max(a[i], cur + a[i]); best = std::max(best, cur); }\n  printf("%d\\n", best);\n}\n` },
  { name: 'Counts |x| instead of x (Python)', problem: 'distinct', language: 'python', buggy: true, minimalN: 2, source: `${PY_READ}print(len(set(abs(x) for x in a)))\n` },
  { name: 'Correct Kadane, different style (C++)', problem: 'max-subarray', language: 'cpp', buggy: false, minimalN: null, source: `${CPP_READ}  long long best = LLONG_MIN, cur = 0;\n  for (auto x : a) { cur += x; best = max(best, cur); if (cur < 0) cur = 0; }\n  printf("%lld\\n", best);\n}\n` },
  { name: 'Correct sort + unique (C++)', problem: 'distinct', language: 'cpp', buggy: false, minimalN: null, source: `${CPP_READ}  sort(a.begin(), a.end());\n  printf("%d\\n", (int)(unique(a.begin(), a.end()) - a.begin()));\n}\n` },
]; // prettier-ignore
