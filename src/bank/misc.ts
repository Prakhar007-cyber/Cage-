/** bank/misc.ts — 25 problems: binary search, intervals, matrices, bits, permutations, simulation. */
import { arrIn, type BankProblem, fmtArr, ints, MODN, PY, PYA, type Rng, sz } from './index';

const intervals = (r: Rng, l: number, max = 1e5) => {
  const n = sz(l, max);
  return `${n}\n${Array.from({ length: n }, () => {
    const a = r.int(0, 1e6);
    return `${a} ${a + r.int(1, 5000)}`;
  }).join('\n')}\n`;
};
const pairs = (s: string) => {
  const t = ints(s);
  return Array.from(
    { length: t[0]! },
    (_, i) => [t[1 + 2 * i]!, t[2 + 2 * i]!] as [number, number],
  );
};
const matrix = (r: Rng, h: number, w: number, lo: number, hi: number) =>
  `${h} ${w}\n${Array.from({ length: h }, () => r.arr(w, lo, hi).join(' ')).join('\n')}\n`;
const readM = (s: string) => {
  const t = ints(s);
  const h = t[0]!,
    w = t[1]!;
  return {
    h,
    w,
    m: Array.from({ length: h }, (_, i) => t.slice(2 + i * w, 2 + (i + 1) * w)),
    rest: t.slice(2 + h * w),
  };
};
const PYM = `${PY}h, w = int(d[0]), int(d[1])\nm = [list(map(int, d[2 + i * w:2 + (i + 1) * w])) for i in range(h)]\n`;
const PYI = `${PY}n = int(d[0])\niv = [(int(d[1 + 2 * i]), int(d[2 + 2 * i])) for i in range(n)]\n`;
const big18 = (r: Rng, l: number) =>
  l < 3
    ? String(r.int(1, 10 ** (3 * l + 2)))
    : `${r.int(1, 10 ** Math.min(2 * l, 8))}${String(r.int(0, 999_999_999)).padStart(9, '0')}`;
const lowerBound = (a: number[], x: number) => {
  let lo = 0,
    hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (a[m]! < x) lo = m + 1;
    else hi = m;
  }
  return lo;
};
const freqSort = (a: number[]) => {
  const c = new Map<number, number>();
  for (const x of a) c.set(x, (c.get(x) ?? 0) + 1);
  return { c, keys: [...c.keys()].sort((x, y) => c.get(y)! - c.get(x)! || x - y) };
};

// prettier-ignore
export const miscProblems: BankProblem[] = [
  { slug: 'binary-search-queries', title: 'Binary search', difficulty: 'easy', tags: ['binary-search'],
    statement: 'Read n (1 ≤ n ≤ 10^5) strictly increasing integers (|a_i| ≤ 10^9), then q (1 ≤ q ≤ 10^5) query values. For each print its 1-based position, or -1 if absent.',
    gen: (r, l) => { const a = [...new Set(r.arr(sz(l, 1e5), -1e6, 1e6))].sort((x, y) => x - y); const q = sz(l, 1e5); return `${fmtArr(a)}${q}\n${Array.from({ length: q }, () => (r.next() < 0.5 ? r.pick(a) : r.int(-1e6, 1e6))).join(' ')}\n`; },
    solve: (s) => { const [a, q] = arrIn(s); return q.slice(1).map((x) => { const i = lowerBound(a, x); return a[i] === x ? i + 1 : -1; }).join(' '); },
    py: `${PYA}pos = {x: i + 1 for i, x in enumerate(a)}\nq = int(d[n + 1])\nprint(*(pos.get(int(x), -1) for x in d[n + 2:n + 2 + q]))\n` },
  { slug: 'count-at-most-queries', title: 'How many are at most x', difficulty: 'easy', tags: ['binary-search', 'sorting'],
    statement: 'Read n (1 ≤ n ≤ 10^5) integers (|a_i| ≤ 10^9), then q (1 ≤ q ≤ 10^5) values x. For each, print how many a_i are ≤ x.',
    gen: (r, l) => { const q = sz(l, 1e5); return `${fmtArr(r.arr(sz(l, 1e5), -1e9, 1e9))}${q}\n${r.arr(q, -1e9, 1e9).join(' ')}\n`; },
    solve: (s) => { const [a0, q] = arrIn(s); const a = a0.sort((x, y) => x - y); return q.slice(1).map((x) => lowerBound(a, x + 1)).join(' '); },
    py: `${PYA}import bisect\na.sort()\nq = int(d[n + 1])\nprint(*(bisect.bisect_right(a, int(x)) for x in d[n + 2:n + 2 + q]))\n` },
  { slug: 'merge-intervals', title: 'Merging intervals', difficulty: 'medium', tags: ['intervals', 'sorting'],
    statement: 'Read n (1 ≤ n ≤ 10^5) closed intervals "l r" (0 ≤ l < r ≤ 10^7). Merge all intervals that overlap or touch; print how many intervals remain.', gen: (r, l) => intervals(r, l),
    solve: (s) => { const iv = pairs(s).sort((a, b) => a[0] - b[0]); let c = 0, end = -Infinity; for (const [a, b] of iv) { if (a > end) c++; end = Math.max(end, b); } return String(c); },
    py: `${PYI}ev = sorted([(l, 0) for l, r in iv] + [(r, 1) for l, r in iv])\nopen_, c = 0, 0\nfor x, typ in ev:\n    if typ == 0:\n        if open_ == 0:\n            c += 1\n        open_ += 1\n    else:\n        open_ -= 1\nprint(c)\n` },
  { slug: 'max-overlap', title: 'Busiest moment', difficulty: 'medium', tags: ['intervals', 'sweep-line'],
    statement: 'Read n (1 ≤ n ≤ 10^5) half-open intervals [l, r) (0 ≤ l < r ≤ 10^7). Print the largest number of intervals that contain a common point.', gen: (r, l) => intervals(r, l),
    solve: (s) => { const ev = pairs(s).flatMap(([a, b]) => [[a, 1], [b, -1]]).sort((x, y) => x[0]! - y[0]! || x[1]! - y[1]!); let c = 0, b = 0; for (const [, d] of ev) (c += d!), (b = Math.max(b, c)); return String(b); },
    py: `${PYI}import heapq\nends, b = [], 0\nfor l, r in sorted(iv):\n    while ends and ends[0] <= l:\n        heapq.heappop(ends)\n    heapq.heappush(ends, r)\n    b = max(b, len(ends))\nprint(b)\n` },
  { slug: 'activity-selection', title: 'Most meetings in one room', difficulty: 'easy', tags: ['intervals', 'greedy'],
    statement: 'Read n (1 ≤ n ≤ 10^5) meetings [s, e) (0 ≤ s < e ≤ 10^7). Print the maximum number of non-overlapping meetings (one may start exactly when another ends).', gen: (r, l) => intervals(r, l),
    solve: (s) => { const iv = pairs(s).sort((a, b) => a[1] - b[1]); let c = 0, end = -Infinity; for (const [a, b] of iv) if (a >= end) (c++, (end = b)); return String(c); },
    py: `${PYI}import bisect\niv.sort(key=lambda x: x[1])\nends = [e for _, e in iv]\nf = [0] * (n + 1)\nfor i, (s, e) in enumerate(iv):\n    j = bisect.bisect_right(ends, s, 0, i)\n    f[i + 1] = max(f[i], f[j] + 1)\nprint(f[n])\n` },
  { slug: 'sort-by-frequency', title: 'Sort by frequency', difficulty: 'easy', tags: ['sorting', 'counting'],
    statement: 'Read n (1 ≤ n ≤ 10^5) integers (|a_i| ≤ 100). Print them ordered by decreasing frequency, ties by increasing value (equal values stay together).', gen: (r, l) => fmtArr(r.arr(sz(l, 1e5), -100, 100)),
    solve: (s) => { const { c, keys } = freqSort(arrIn(s)[0]); return keys.flatMap((k) => new Array<number>(c.get(k)!).fill(k)).join(' '); },
    py: `${PYA}from collections import Counter\nc = Counter(a)\nprint(*sorted(a, key=lambda x: (-c[x], x)))\n` },
  { slug: 'matrix-transpose', title: 'Transpose a matrix', difficulty: 'easy', tags: ['matrices'],
    statement: 'Read h and w (1 ≤ h, w ≤ 300) and an h×w matrix of integers. Print its w×h transpose, one row per line.', gen: (r, l) => matrix(r, sz(l, 300), sz(l, 300), -1e9, 1e9),
    solve: (s) => { const { h, w, m } = readM(s); return Array.from({ length: w }, (_, j) => Array.from({ length: h }, (_, i) => m[i]![j]).join(' ')).join('\n'); },
    py: `${PYM}print("\\n".join(" ".join(map(str, col)) for col in zip(*m)))\n` },
  { slug: 'matrix-multiply-mod', title: 'Matrix product modulo a prime', difficulty: 'medium', tags: ['matrices', 'math'],
    statement: 'Read n (1 ≤ n ≤ 60), then two n×n matrices A and B with entries 0 to 10^9. Print A·B modulo 1000000007, one row per line.',
    gen: (r, l) => { const n = sz(l, 60); const M = () => Array.from({ length: n }, () => r.arr(n, 0, 1e9).join(' ')).join('\n'); return `${n}\n${M()}\n${M()}\n`; },
    solve: (s) => { const t = ints(s).map(BigInt); const n = Number(t[0]); const A = (i: number, j: number) => t[1 + i * n + j]!, B = (i: number, j: number) => t[1 + n * n + i * n + j]!; return Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => { let x = 0n; for (let k = 0; k < n; k++) x += A(i, k) * B(k, j); return String(x % MODN); }).join(' ')).join('\n'); },
    py: `${PY}n = int(d[0])\nv = list(map(int, d[1:]))\nA = [v[i * n:(i + 1) * n] for i in range(n)]\nB = [v[n * n + i * n:n * n + (i + 1) * n] for i in range(n)]\nBt = list(zip(*B))\nfor row in A:\n    print(*(sum(x * y for x, y in zip(row, col)) % 1000000007 for col in Bt))\n` },
  { slug: 'spiral-order', title: 'Spiral traversal', difficulty: 'medium', tags: ['matrices', 'simulation'],
    statement: 'Read h and w (1 ≤ h, w ≤ 300) and an h×w matrix. Print its elements in clockwise spiral order starting from the top-left corner.', gen: (r, l) => matrix(r, sz(l, 300), sz(l, 200), 0, 99),
    solve: (s) => { const { h, w, m } = readM(s); const out: number[] = []; let t = 0, b = h - 1, L = 0, R = w - 1; while (t <= b && L <= R) { for (let j = L; j <= R; j++) out.push(m[t]![j]!); for (let i = t + 1; i <= b; i++) out.push(m[i]![R]!); if (t < b) for (let j = R - 1; j >= L; j--) out.push(m[b]![j]!); if (L < R) for (let i = b - 1; i > t; i--) out.push(m[i]![L]!); t++, b--, L++, R--; } return out.join(' '); },
    py: `${PYM}out = []\nwhile m:\n    out += m.pop(0)\n    m = [list(r) for r in zip(*m)][::-1]\nprint(*out)\n` },
  { slug: 'rotate-matrix', title: 'Rotate a matrix', difficulty: 'easy', tags: ['matrices'],
    statement: 'Read h and w (1 ≤ h, w ≤ 300) and an h×w matrix. Print it rotated 90° clockwise (a w×h matrix), one row per line.', gen: (r, l) => matrix(r, sz(l, 300), sz(l, 250), 0, 999),
    solve: (s) => { const { h, w, m } = readM(s); return Array.from({ length: w }, (_, j) => Array.from({ length: h }, (_, i) => m[h - 1 - i]![j]).join(' ')).join('\n'); },
    py: `${PYM}print("\\n".join(" ".join(map(str, r)) for r in zip(*m[::-1])))\n` },
  { slug: 'richest-row', title: 'Row with the largest sum', difficulty: 'easy', tags: ['matrices'],
    statement: 'Read h and w (1 ≤ h, w ≤ 300) and an h×w matrix (|v| ≤ 10^9). Print the 1-based index of the row with the largest sum (the first one on a tie).', gen: (r, l) => matrix(r, sz(l, 300), sz(l, 300), -10, 10),
    solve: (s) => { const sums = readM(s).m.map((row) => row.reduce((a, b) => a + b, 0)); return String(sums.indexOf(Math.max(...sums)) + 1); },
    py: `${PYM}sums = [sum(r) for r in m]\nprint(sums.index(max(sums)) + 1)\n` },
  { slug: 'set-union-size', title: 'Size of a union', difficulty: 'easy', tags: ['hashing'],
    statement: 'Read n and n integers, then m and m integers (1 ≤ n, m ≤ 10^5, |values| ≤ 10^9). Print the number of distinct values appearing in either list.',
    gen: (r, l) => fmtArr(r.arr(sz(l, 1e5), 0, sz(l, 1e5))) + fmtArr(r.arr(sz(l, 1e5), 0, sz(l, 1e5))),
    solve: (s) => { const [a, rest] = arrIn(s); return String(new Set([...a, ...rest.slice(1)]).size); }, py: `${PYA}m = int(d[n + 1])\nprint(len(set(a) | set(map(int, d[n + 2:n + 2 + m]))))\n` },
  { slug: 'set-intersection-size', title: 'Size of an intersection', difficulty: 'easy', tags: ['hashing'],
    statement: 'Read n and n integers, then m and m integers (1 ≤ n, m ≤ 10^5, |values| ≤ 10^9). Print the number of distinct values appearing in both lists.',
    gen: (r, l) => fmtArr(r.arr(sz(l, 1e5), 0, sz(l, 1e5))) + fmtArr(r.arr(sz(l, 1e5), 0, sz(l, 1e5))),
    solve: (s) => { const [a, rest] = arrIn(s); const b = new Set(rest.slice(1)); return String(new Set(a.filter((x) => b.has(x))).size); }, py: `${PYA}m = int(d[n + 1])\nprint(len(set(a) & set(map(int, d[n + 2:n + 2 + m]))))\n` },
  { slug: 'evaluate-rpn', title: 'Reverse Polish notation', difficulty: 'medium', tags: ['stack', 'math'],
    statement: 'Read one line: a valid expression in reverse Polish notation with up to 10^5 tokens: integers 0 to 10^9 and the operators + − *. Print its value modulo 1000000007 (as a number in 0..10^9+6).',
    gen: (r, l) => { const out: string[] = []; let depth = 0; const n = sz(l, 5e4); for (let i = 0; i < n; i++) { if (depth >= 2 && r.next() < 0.5) { out.push(r.pick(['+', '-', '*'])); depth--; } else { out.push(String(r.int(0, 1e9))); depth++; } } while (depth > 1) { out.push(r.pick(['+', '*'])); depth--; } return out.join(' '); },
    solve: (s) => { const st: bigint[] = []; for (const tok of s.trim().split(/\s+/)) { if ('+-*'.includes(tok)) { const b = st.pop()!, a = st.pop()!; st.push((((tok === '+' ? a + b : tok === '-' ? a - b : a * b) % MODN) + MODN) % MODN); } else st.push(BigInt(tok)); } return String(st[0]); },
    py: `import sys\nM = 10**9 + 7\nst = []\nfor t in sys.stdin.read().split():\n    if t in "+-*":\n        b, a = st.pop(), st.pop()\n        st.append((a + b if t == "+" else a - b if t == "-" else a * b) % M)\n    else:\n        st.append(int(t))\nprint(st[0] % M)\n` },
  { slug: 'josephus', title: 'Josephus problem', difficulty: 'medium', tags: ['math', 'simulation'],
    statement: 'Read n (1 ≤ n ≤ 2000) and k (1 ≤ k ≤ 10^5). People 1..n stand in a circle; counting from person 1, every k-th person is removed. Print the last remaining person.', gen: (r, l) => `${l === 0 ? 7 : r.int(1, sz(l, 2000))} ${l === 0 ? 3 : r.int(1, 1e5)}`,
    solve: (s) => { const [n, k] = ints(s); let j = 0; for (let i = 2; i <= n!; i++) j = (j + k!) % i; return String(j + 1); },
    py: `n, k = map(int, input().split())\np = list(range(1, n + 1))\ni = 0\nwhile len(p) > 1:\n    i = (i + k - 1) % len(p)\n    p.pop(i)\nprint(p[0])\n` },
  { slug: 'running-median', title: 'Running median', difficulty: 'hard', tags: ['heap', 'data-structures'],
    statement: 'Read n (1 ≤ n ≤ 2·10^4) integers (|a_i| ≤ 10^9) one at a time. After each, print the lower median of the values read so far (element ⌊(k+1)/2⌋ of the sorted prefix of length k).', gen: (r, l) => fmtArr(r.arr(sz(l, 2e4), -1e9, 1e9)),
    solve: (s) => { const lo: number[] = [], out: number[] = []; for (const x of arrIn(s)[0]) { lo.splice(lowerBound(lo, x), 0, x); out.push(lo[Math.floor((lo.length + 1) / 2) - 1]!); } return out.join(' '); },
    py: `${PYA}import heapq\nlow, high, out = [], [], []\nfor x in a:\n    if not low or x <= -low[0]:\n        heapq.heappush(low, -x)\n    else:\n        heapq.heappush(high, x)\n    if len(low) > len(high) + 1:\n        heapq.heappush(high, -heapq.heappop(low))\n    elif len(high) > len(low):\n        heapq.heappush(low, -heapq.heappop(high))\n    out.append(-low[0])\nprint(*out)\n` },
  { slug: 'top-k-frequent', title: 'Top k frequent values', difficulty: 'medium', tags: ['counting', 'sorting'],
    statement: 'Read n (1 ≤ n ≤ 10^5) integers (|a_i| ≤ 1000), then k (1 ≤ k ≤ number of distinct values). Print the k most frequent values, by decreasing frequency, ties by increasing value.',
    gen: (r, l) => { const a = r.arr(sz(l, 1e5), -50, 50); return `${fmtArr(a)}${r.int(1, new Set(a).size)}\n`; },
    solve: (s) => { const [a, [k]] = arrIn(s); return freqSort(a).keys.slice(0, k).join(' '); },
    py: `${PYA}from collections import Counter\nk = int(d[n + 1])\nc = Counter(a)\nprint(*sorted(c, key=lambda x: (-c[x], x))[:k])\n` },
  { slug: 'xor-all', title: 'XOR of everything', difficulty: 'easy', tags: ['bits'],
    statement: 'Read n (1 ≤ n ≤ 10^5) integers (0 ≤ a_i < 2^30). Print the bitwise XOR of all of them.', gen: (r, l) => fmtArr(r.arr(sz(l, 1e5), 0, 2 ** 30 - 1)),
    solve: (s) => String(arrIn(s)[0].reduce((x, y) => (x ^ y) >>> 0, 0)), py: `${PYA}from functools import reduce\nimport operator\nprint(reduce(operator.xor, a, 0))\n` },
  { slug: 'single-number', title: 'The lonely number', difficulty: 'easy', tags: ['bits', 'hashing'],
    statement: 'Read n (odd, 1 ≤ n < 2·10^5) integers (0 ≤ a_i < 2^30): every value appears exactly twice except one. Print that one.',
    gen: (r, l) => { const k = sz(l, 5e4, 0); const v = [...new Set(r.arr(k + 1, 0, 2 ** 30 - 1))]; const lone = v.pop()!; return fmtArr(r.shuffle([...v, ...v, lone])); },
    solve: (s) => String(arrIn(s)[0].reduce((x, y) => (x ^ y) >>> 0, 0)), py: `${PYA}from collections import Counter\nprint(next(x for x, c in Counter(a).items() if c == 1))\n` },
  { slug: 'count-bits-up-to-n', title: 'Set bits from 1 to n', difficulty: 'medium', tags: ['bits', 'math'],
    statement: 'Read n (1 ≤ n ≤ 10^15). Print the total number of 1 bits in the binary representations of 1, 2, ..., n.', gen: (r, l) => big18(r, Math.min(l, 4)),
    solve: (s) => { const n = BigInt(s.trim()) + 1n; let t = 0n; for (let b = 1n; b <= n; b <<= 1n) { const full = (n / (b << 1n)) * b; const rem = n % (b << 1n) - b; t += full + (rem > 0n ? rem : 0n); } return String(t); },
    py: `import sys\nsys.setrecursionlimit(10000)\ndef f(n):\n    if n <= 0:\n        return 0\n    k = n.bit_length() - 1\n    p = 1 << k\n    return k * (p >> 1) + (n - p + 1) + f(n - p)\nprint(f(int(input())))\n` },
  { slug: 'gray-code', title: 'Gray code', difficulty: 'easy', tags: ['bits'],
    statement: 'Read n (0 ≤ n ≤ 10^18). Print the n-th reflected binary Gray code, n XOR (n >> 1), in decimal.', gen: (r, l) => (l === 0 ? '5' : big18(r, l)),
    solve: (s) => { const n = BigInt(s.trim()); return String(n ^ (n >> 1n)); },
    py: `n = int(input())\nb = bin(n)[2:]\ng = b[0] + "".join("1" if b[i] != b[i - 1] else "0" for i in range(1, len(b)))\nprint(int(g, 2))\n` },
  { slug: 'power-of-two', title: 'Power of two', difficulty: 'easy', tags: ['bits'],
    statement: 'Read n (1 ≤ n ≤ 10^18). Print YES if n is a power of two, otherwise NO.', gen: (r, l) => (l % 2 ? String(2n ** BigInt(r.int(0, 59))) : big18(r, l)),
    solve: (s) => { const n = BigInt(s.trim()); return (n & (n - 1n)) === 0n ? 'YES' : 'NO'; }, py: `n = int(input())\nprint("YES" if bin(n).count("1") == 1 else "NO")\n` },
  { slug: 'next-permutation', title: 'Next permutation', difficulty: 'medium', tags: ['permutations'],
    statement: 'Read n (1 ≤ n ≤ 10^5) and a sequence of n integers (|a_i| ≤ 10^9). Print the next lexicographically greater rearrangement, or the smallest one (sorted ascending) if it is already the largest.', gen: (r, l) => fmtArr(l === 1 ? [5, 4, 3, 1] : r.arr(sz(l, 1e5), 1, 5)),
    solve: (s) => { const [a] = arrIn(s); let i = a.length - 2; while (i >= 0 && a[i]! >= a[i + 1]!) i--; if (i >= 0) { let j = a.length - 1; while (a[j]! <= a[i]!) j--; [a[i], a[j]] = [a[j]!, a[i]!]; } return [...a.slice(0, i + 1), ...a.slice(i + 1).reverse()].join(' '); },
    py: `${PYA}i = n - 2\nwhile i >= 0 and a[i] >= a[i + 1]:\n    i -= 1\nif i < 0:\n    print(*sorted(a))\nelse:\n    tail = sorted(a[i:])\n    nxt = min(x for x in tail if x > a[i])\n    tail.remove(nxt)\n    print(*(a[:i] + [nxt] + tail))\n` },
  { slug: 'all-permutations', title: 'All permutations', difficulty: 'easy', tags: ['permutations', 'backtracking'],
    statement: 'Read n (1 ≤ n ≤ 7). Print every permutation of 1..n in lexicographic order, one per line.', gen: (_r, l) => String([1, 2, 3, 5, 6, 7][l]),
    solve: (s) => { const n = ints(s)[0]!; const out: string[] = []; const rec = (p: number[], left: number[]) => { if (!left.length) return void out.push(p.join(' ')); for (const x of left) rec([...p, x], left.filter((y) => y !== x)); }; rec([], Array.from({ length: n }, (_, i) => i + 1)); return out.join('\n'); },
    py: `from itertools import permutations\nn = int(input())\nprint("\\n".join(" ".join(map(str, p)) for p in permutations(range(1, n + 1))))\n` },
  { slug: 'min-stack', title: 'Stack with minimum', difficulty: 'medium', tags: ['stack', 'data-structures'],
    statement: 'Read q (1 ≤ q ≤ 5000) operations: "push x" (|x| ≤ 10^9), "pop" (stack non-empty) or "min" (stack non-empty). For each min, print the smallest value currently on the stack.',
    gen: (r, l) => { const ops: string[] = []; let size = 0; for (let i = 0; i < sz(l, 5000); i++) { const c = size === 0 ? 0 : r.int(0, 2); if (c === 0) (ops.push(`push ${r.int(-1e9, 1e9)}`), size++); else if (c === 1) (ops.push('pop'), size--); else ops.push('min'); } if (size) ops.push('min'); return `${ops.length}\n${ops.join('\n')}\n`; },
    solve: (s) => { const L = s.trim().split('\n').slice(1); const mins: number[] = [], out: number[] = []; for (const op of L) { const [c, x] = op.trim().split(' '); if (c === 'push') mins.push(Math.min(Number(x), mins.length ? mins.at(-1)! : Infinity)); else if (c === 'pop') mins.pop(); else out.push(mins.at(-1)!); } return out.join('\n'); },
    py: `import sys\nL = sys.stdin.read().split("\\n")\nst, out = [], []\nfor op in L[1:1 + int(L[0])]:\n    p = op.split()\n    if p[0] == "push":\n        st.append(int(p[1]))\n    elif p[0] == "pop":\n        st.pop()\n    else:\n        out.append(min(st))\nprint("\\n".join(map(str, out)))\n` },
];
