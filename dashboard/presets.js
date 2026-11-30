/**
 * presets.js — example programs for the "Run code" tab, per problem slug and language.
 * "sum" (A + B) shows every verdict. "distinct" and "max-subarray" show what the analysers
 * catch: solutions that are ACCEPTED on the (realistically weak) hidden tests but are too slow
 * or wrong — run them, then click "Analyse complexity" / "Find counterexample".
 */
import { MORE_DISTINCT, MORE_MAX_SUBARRAY } from './presets-more.js';

const PY_READ =
  'import sys\nd = sys.stdin.buffer.read().split()\nn = int(d[0])\na = list(map(int, d[1:n + 1]))\n';
const CPP_READ =
  '#include <bits/stdc++.h>\nusing namespace std;\nint main() {\n  int n; scanf("%d", &n);\n  vector<long long> a(n);\n  for (auto &x : a) scanf("%lld", &x);\n';

const SUM = {
  python: {
    'AC — correct': 'a, b = map(int, input().split())\nprint(a + b)\n',
    'WA — wrong formula': 'a, b = map(int, input().split())\nprint(a * b)\n',
    'TLE — infinite loop': 'while True:\n    pass\n',
    'MLE — 400 MB buffer': 'x = bytearray(400 * 1024 * 1024)\nprint(len(x))\n',
    'RE — exception': 'raise ValueError("boom")\n',
    'OLE — output flood': 'while True:\n    print("spam " * 20)\n',
  },
  cpp: {
    'AC — correct':
      '#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b << "\\n";\n}\n',
    'WA — off by one':
      '#include <iostream>\nint main() {\n  long long a, b;\n  std::cin >> a >> b;\n  std::cout << a + b + 1 << "\\n";\n}\n',
    'TLE — infinite loop': 'int main() {\n  volatile unsigned long x = 0;\n  for (;;) x++;\n}\n',
    'MLE — 400 MB vector':
      '#include <vector>\n#include <cstdio>\nint main() {\n  std::vector<char> v(400u << 20, 1);\n  printf("%d", v[12345]);\n}\n',
    'RE — null pointer': 'int main() {\n  volatile int *p = nullptr;\n  *p = 1;\n}\n',
    'CE — syntax error': 'int main() { this is not c++ }\n',
  },
  javascript: {
    'AC — correct':
      'const [a, b] = require("fs").readFileSync(0, "utf8").trim().split(/\\s+/).map(Number);\nconsole.log(a + b);\n',
    'WA — constant': 'console.log(42);\n',
    'TLE — infinite loop': 'for (;;) {}\n',
    'MLE — growing array': 'const a = [];\nfor (;;) a.push(new Array(1e6).fill(7));\n',
    'RE — throw': 'throw new Error("boom");\n',
  },
  java: {
    'AC — correct (class must be Main)':
      'import java.util.*;\n\npublic class Main {\n  public static void main(String[] args) {\n    Scanner in = new Scanner(System.in);\n    long a = in.nextLong(), b = in.nextLong();\n    System.out.println(a + b);\n  }\n}\n',
    'WA — constant':
      'public class Main {\n  public static void main(String[] args) {\n    System.out.println(42);\n  }\n}\n',
    'RE — array index':
      'public class Main {\n  public static void main(String[] args) {\n    int[] x = new int[1];\n    System.out.println(x[5]);\n  }\n}\n',
    'CE — type error':
      'public class Main {\n  public static void main(String[] args) {\n    int x = "no";\n  }\n}\n',
  },
  go: {
    'AC — correct':
      'package main\n\nimport (\n\t"bufio"\n\t"fmt"\n\t"os"\n)\n\nfunc main() {\n\tr := bufio.NewReader(os.Stdin)\n\tvar a, b int64\n\tfmt.Fscan(r, &a, &b)\n\tfmt.Println(a + b)\n}\n',
    'WA — constant': 'package main\n\nimport "fmt"\n\nfunc main() { fmt.Println(42) }\n',
    'RE — index out of range':
      'package main\n\nimport "fmt"\n\nfunc main() {\n\tvar a []int\n\tfmt.Println(a[3])\n}\n',
    'CE — syntax error': 'package main\n\nfunc main() { x := }\n',
  },
  csharp: {
    'AC — correct':
      'using System;\n\nclass Program {\n  static void Main() {\n    var p = Console.ReadLine().Split();\n    Console.WriteLine(long.Parse(p[0]) + long.Parse(p[1]));\n  }\n}\n',
    'WA — constant':
      'using System;\n\nclass Program {\n  static void Main() { Console.WriteLine(42); }\n}\n',
    'RE — index out of range':
      'class Program {\n  static void Main() {\n    int[] a = new int[1];\n    System.Console.WriteLine(a[5]);\n  }\n}\n',
    'CE — type error': 'class Program {\n  static void Main() { int x = "no"; }\n}\n',
  },
  rust: {
    'AC — correct':
      'use std::io::Read;\n\nfn main() {\n    let mut s = String::new();\n    std::io::stdin().read_to_string(&mut s).unwrap();\n    let v: Vec<i64> = s.split_whitespace().map(|x| x.parse().unwrap()).collect();\n    println!("{}", v[0] + v[1]);\n}\n',
    'WA — constant': 'fn main() {\n    println!("42");\n}\n',
    'TLE — loop (black_box stops LLVM deleting it)':
      'fn main() {\n    let mut x: u64 = 0;\n    loop {\n        x = std::hint::black_box(x.wrapping_add(1));\n        if x == 0 { break; }\n    }\n    println!("{}", x);\n}\n',
    'CE — type error': 'fn main() {\n    let x: i32 = "no";\n}\n',
  },
};

const DISTINCT = {
  python: {
    'AC but O(n²) — list membership': `${PY_READ}seen = []\nfor x in a:\n    if x not in seen:\n        seen.append(x)\nprint(len(seen))\n`,
    'AC, O(n) — set': `${PY_READ}print(len(set(a)))\n`,
    'AC, O(n log n) — sort + scan': `${PY_READ}a.sort()\nprint(1 + sum(1 for i in range(1, n) if a[i] != a[i - 1]))\n`,
    'Buggy — counts |x|': `${PY_READ}print(len(set(abs(x) for x in a)))\n`,
  },
  cpp: {
    'AC but O(n²) — nested loops': `${CPP_READ}  int c = 0;\n  for (int i = 0; i < n; i++) {\n    bool dup = false;\n    for (int j = 0; j < i; j++) if (a[j] == a[i]) { dup = true; break; }\n    if (!dup) c++;\n  }\n  printf("%d\\n", c);\n}\n`,
    'AC, O(n log n) — sort + unique': `${CPP_READ}  sort(a.begin(), a.end());\n  printf("%d\\n", (int)(unique(a.begin(), a.end()) - a.begin()));\n}\n`,
  },
};

const MAX_SUBARRAY = {
  python: {
    'AC but wrong — Kadane from 0': `${PY_READ}best = cur = 0\nfor x in a:\n    cur = max(0, cur + x)\n    best = max(best, cur)\nprint(best)\n`,
    'AC, correct Kadane': `${PY_READ}best = cur = a[0]\nfor x in a[1:]:\n    cur = max(x, cur + x)\n    best = max(best, cur)\nprint(best)\n`,
    'AC but O(n²) — all pairs': `${PY_READ}best = a[0]\nfor i in range(n):\n    s = 0\n    for j in range(i, n):\n        s += a[j]\n        if s > best: best = s\nprint(best)\n`,
  },
  cpp: {
    'AC but wrong — 32-bit int overflow': `#include <bits/stdc++.h>\nint main() {\n  int n; scanf("%d", &n);\n  std::vector<int> a(n);\n  for (auto &x : a) scanf("%d", &x);\n  int best = a[0], cur = a[0];\n  for (int i = 1; i < n; i++) { cur = std::max(a[i], cur + a[i]); best = std::max(best, cur); }\n  printf("%d\\n", best);\n}\n`,
    'AC, correct Kadane': `${CPP_READ}  long long best = a[0], cur = a[0];\n  for (int i = 1; i < n; i++) { cur = max(a[i], cur + a[i]); best = max(best, cur); }\n  printf("%lld\\n", best);\n}\n`,
  },
};

Object.assign(DISTINCT, MORE_DISTINCT);
Object.assign(MAX_SUBARRAY, MORE_MAX_SUBARRAY);

const BY_SLUG = { sum: SUM, distinct: DISTINCT, 'max-subarray': MAX_SUBARRAY };

/** Presets for a problem + language (an empty editor when there are none). */
export function presetsFor(slug, lang) {
  return BY_SLUG[slug]?.[lang] ?? { '— no preset, write your own —': '' };
}

/** Problems with dedicated presets come first in the selector. */
export const FEATURED = ['sum', 'distinct', 'max-subarray'];
