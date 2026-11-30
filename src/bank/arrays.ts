/** bank/arrays.ts — 25 array problems: scans, sorting, counting, queries (see bank/index.ts). */
import { arrIn, type BankProblem, fmtArr, PYA, type Rng, sz } from './index';

const A = 'Read n (1 ≤ n ≤ 10^5) and n integers a_1..a_n (|a_i| ≤ 10^9).';
const arr = (r: Rng, l: number, max = 1e5, lo = -1e9, hi = 1e9, min = 1) =>
  fmtArr(r.arr(sz(l, max, min), lo, hi));
const queries = (r: Rng, n: number, q: number) =>
  `${q}\n${Array.from({ length: q }, () => {
    const a = r.int(1, n),
      b = r.int(1, n);
    return `${Math.min(a, b)} ${Math.max(a, b)}`;
  }).join('\n')}\n`;
// No Math.max(...a): spreading 10^5 arguments can overflow the call stack.
const max = (a: number[]) => a.reduce((m, x) => (x > m ? x : m), -Infinity);
const min = (a: number[]) => a.reduce((m, x) => (x < m ? x : m), Infinity);
const sorted = (a: number[]) => [...a].sort((x, y) => x - y);
const counts = (a: number[]) => {
  const m = new Map<number, number>();
  for (const x of a) m.set(x, (m.get(x) ?? 0) + 1);
  return m;
};
function inversions(a: number[]): number {
  if (a.length < 2) return 0;
  const m = a.length >> 1,
    l = a.slice(0, m),
    r = a.slice(m);
  let c = inversions(l) + inversions(r),
    i = 0,
    j = 0,
    k = 0;
  while (i < l.length && j < r.length) {
    if (l[i]! <= r[j]!) a[k++] = l[i++]!;
    else {
      a[k++] = r[j++]!;
      c += l.length - i;
    }
  }
  while (i < l.length) a[k++] = l[i++]!;
  while (j < r.length) a[k++] = r[j++]!;
  return c;
}

// prettier-ignore
export const arrayProblems: BankProblem[] = [
  { slug: 'array-max', title: 'Maximum element', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the largest element.`, gen: (r, l) => arr(r, l),
    solve: (s) => String(max(arrIn(s)[0])), py: `${PYA}print(max(a))\n` },
  { slug: 'array-min-index', title: 'Position of the minimum', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the 1-based index of the first occurrence of the smallest element.`, gen: (r, l) => arr(r, l, 1e5, -50, 50),
    solve: (s) => { const [a] = arrIn(s); return String(a.indexOf(min(a)) + 1); }, py: `${PYA}print(a.index(min(a)) + 1)\n` },
  { slug: 'array-sum', title: 'Sum of an array', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the sum of all elements.`, gen: (r, l) => arr(r, l),
    solve: (s) => String(arrIn(s)[0].reduce((t, x) => t + x, 0)), py: `${PYA}print(sum(a))\n` },
  { slug: 'sort-ascending', title: 'Sort ascending', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: `${A} Print the elements in non-decreasing order.`, gen: (r, l) => arr(r, l),
    solve: (s) => sorted(arrIn(s)[0]).join(' '), py: `${PYA}print(*sorted(a))\n` },
  { slug: 'sort-descending', title: 'Sort descending', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: `${A} Print the elements in non-increasing order.`, gen: (r, l) => arr(r, l),
    solve: (s) => sorted(arrIn(s)[0]).reverse().join(' '), py: `${PYA}print(*sorted(a, reverse=True))\n` },
  { slug: 'second-largest', title: 'Second largest value', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the largest value strictly smaller than the maximum, or NONE if all elements are equal.`,
    gen: (r, l) => (l === 1 ? fmtArr([7, 7, 7]) : arr(r, l, 1e5, -20, 20)),
    solve: (s) => { const [a] = arrIn(s); const m = max(a); const b = a.filter((x) => x < m); return b.length ? String(max(b)) : 'NONE'; },
    py: `${PYA}m = max(a)\nb = [x for x in a if x < m]\nprint(max(b) if b else "NONE")\n` },
  { slug: 'count-even', title: 'Count even numbers', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print how many elements are even.`, gen: (r, l) => arr(r, l),
    solve: (s) => String(arrIn(s)[0].filter((x) => x % 2 === 0).length), py: `${PYA}print(sum(1 for x in a if x % 2 == 0))\n` },
  { slug: 'prefix-sum-queries', title: 'Range sum queries', difficulty: 'easy', tags: ['arrays', 'prefix-sums'],
    statement: `${A} Then q (1 ≤ q ≤ 10^5) queries "l r" (1 ≤ l ≤ r ≤ n). For each, print a_l + ... + a_r on its own line.`,
    gen: (r, l) => { const n = sz(l, 1e5); return fmtArr(r.arr(n, -1e9, 1e9)) + queries(r, n, sz(l, 1e5)); },
    solve: (s) => { const [a, q] = arrIn(s); const p = [0]; for (const x of a) p.push(p.at(-1)! + x); const out = []; for (let i = 0; i < q[0]!; i++) out.push(p[q[2 + 2 * i]!]! - p[q[1 + 2 * i]! - 1]!); return out.join('\n'); },
    py: `${PYA}q = int(d[n + 1])\np = [0]\nfor x in a:\n    p.append(p[-1] + x)\nout = []\nfor i in range(q):\n    l, r = int(d[n + 2 + 2 * i]), int(d[n + 3 + 2 * i])\n    out.append(p[r] - p[l - 1])\nprint("\\n".join(map(str, out)))\n` },
  { slug: 'range-max-queries', title: 'Range maximum queries', difficulty: 'easy', tags: ['arrays'],
    statement: 'Read n (1 ≤ n ≤ 2000), n integers (|a_i| ≤ 10^9), then q (1 ≤ q ≤ 2000) queries "l r". For each, print max(a_l..a_r) on its own line.',
    gen: (r, l) => { const n = sz(l, 2000); return fmtArr(r.arr(n, -1e9, 1e9)) + queries(r, n, sz(l, 2000)); },
    solve: (s) => { const [a, q] = arrIn(s); const out = []; for (let i = 0; i < q[0]!; i++) out.push(max(a.slice(q[1 + 2 * i]! - 1, q[2 + 2 * i]!))); return out.join('\n'); },
    py: `${PYA}q = int(d[n + 1])\nout = []\nfor i in range(q):\n    l, r = int(d[n + 2 + 2 * i]), int(d[n + 3 + 2 * i])\n    out.append(max(a[l - 1:r]))\nprint("\\n".join(map(str, out)))\n` },
  { slug: 'max-circular-subarray', title: 'Maximum circular subarray', difficulty: 'medium', tags: ['arrays', 'kadane'],
    statement: `${A} The array is circular. Print the maximum sum of a non-empty contiguous (possibly wrapping) subarray.`, gen: (r, l) => arr(r, l, 1e5, -100, 100),
    solve: (s) => { const [a] = arrIn(s); let mx = -Infinity, mn = Infinity, c1 = 0, c2 = 0, t = 0; for (const x of a) { c1 = Math.max(x, c1 + x); mx = Math.max(mx, c1); c2 = Math.min(x, c2 + x); mn = Math.min(mn, c2); t += x; } return String(mx < 0 ? mx : Math.max(mx, t - mn)); },
    py: `${PYA}mx, mn, c1, c2 = -10**18, 10**18, 0, 0\nfor x in a:\n    c1 = max(x, c1 + x)\n    mx = max(mx, c1)\n    c2 = min(x, c2 + x)\n    mn = min(mn, c2)\nprint(mx if mx < 0 else max(mx, sum(a) - mn))\n` },
  { slug: 'max-product-pair', title: 'Maximum product of two', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: 'Read n (2 ≤ n ≤ 10^5) and n integers (|a_i| ≤ 10^9). Print the maximum of a_i·a_j over i < j.', gen: (r, l) => arr(r, l, 1e5, -1e9, 1e9, 2),
    solve: (s) => { const b = sorted(arrIn(s)[0]).map(BigInt); const x = b[0]! * b[1]!, y = b.at(-1)! * b.at(-2)!; return String(x > y ? x : y); },
    py: `${PYA}a.sort()\nprint(max(a[0] * a[1], a[-1] * a[-2]))\n` },
  { slug: 'two-sum-exists', title: 'Two numbers with a given sum', difficulty: 'easy', tags: ['arrays', 'hashing'],
    statement: `${A} Then an integer k. Print YES if there are i < j with a_i + a_j = k, else NO.`,
    gen: (r, l) => { const a = r.arr(sz(l, 1e5), -1e6, 1e6); const k = l % 2 ? a[0]! + a.at(-1)! : r.int(-2e6, 2e6); return `${fmtArr(a)}${a.length === 1 ? 5 : k}\n`; },
    solve: (s) => { const [a, [k]] = arrIn(s); const seen = new Set<number>(); for (const x of a) { if (seen.has(k! - x)) return 'YES'; seen.add(x); } return 'NO'; },
    py: `${PYA}k = int(d[n + 1])\nseen = set()\nok = False\nfor x in a:\n    if k - x in seen:\n        ok = True\n    seen.add(x)\nprint("YES" if ok else "NO")\n` },
  { slug: 'count-pairs-with-sum', title: 'Count pairs with a given sum', difficulty: 'medium', tags: ['arrays', 'hashing'],
    statement: `${A} Then an integer k. Print the number of pairs i < j with a_i + a_j = k.`,
    gen: (r, l) => `${fmtArr(r.arr(sz(l, 1e5), -20, 20))}${r.int(-10, 10)}\n`,
    solve: (s) => { const [a, [k]] = arrIn(s); const m = new Map<number, number>(); let c = 0; for (const x of a) { c += m.get(k! - x) ?? 0; m.set(x, (m.get(x) ?? 0) + 1); } return String(c); },
    py: `${PYA}k = int(d[n + 1])\nfrom collections import Counter\nm = Counter()\nc = 0\nfor x in a:\n    c += m[k - x]\n    m[x] += 1\nprint(c)\n` },
  { slug: 'count-inversions', title: 'Counting inversions', difficulty: 'medium', tags: ['arrays', 'divide-and-conquer'],
    statement: `${A} Print the number of pairs i < j with a_i > a_j.`, gen: (r, l) => arr(r, l, 1e5, -1000, 1000),
    solve: (s) => String(inversions(arrIn(s)[0])),
    py: `${PYA}def ms(a):\n    if len(a) < 2:\n        return a, 0\n    m = len(a) // 2\n    l, x = ms(a[:m])\n    r, y = ms(a[m:])\n    out, i, j, c = [], 0, 0, x + y\n    while i < len(l) and j < len(r):\n        if l[i] <= r[j]:\n            out.append(l[i]); i += 1\n        else:\n            out.append(r[j]); j += 1; c += len(l) - i\n    return out + l[i:] + r[j:], c\nprint(ms(a)[1])\n` },
  { slug: 'lis-length', title: 'Longest increasing subsequence', difficulty: 'medium', tags: ['arrays', 'dp', 'binary-search'],
    statement: `${A} Print the length of the longest strictly increasing subsequence.`, gen: (r, l) => arr(r, l, 1e5, -1000, 1000),
    solve: (s) => { const t: number[] = []; for (const x of arrIn(s)[0]) { let lo = 0, hi = t.length; while (lo < hi) { const m = (lo + hi) >> 1; if (t[m]! < x) lo = m + 1; else hi = m; } t[lo] = x; } return String(t.length); },
    py: `${PYA}from bisect import bisect_left\nt = []\nfor x in a:\n    i = bisect_left(t, x)\n    if i == len(t):\n        t.append(x)\n    else:\n        t[i] = x\nprint(len(t))\n` },
  { slug: 'longest-increasing-run', title: 'Longest increasing run', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the length of the longest contiguous strictly increasing segment.`, gen: (r, l) => arr(r, l, 1e5, 0, 5),
    solve: (s) => { const [a] = arrIn(s); let b = 1, c = 1; for (let i = 1; i < a.length; i++) { c = a[i]! > a[i - 1]! ? c + 1 : 1; b = Math.max(b, c); } return String(b); },
    py: `${PYA}b = c = 1\nfor i in range(1, n):\n    c = c + 1 if a[i] > a[i - 1] else 1\n    b = max(b, c)\nprint(b)\n` },
  { slug: 'majority-element', title: 'Majority element', difficulty: 'easy', tags: ['arrays', 'counting'],
    statement: `${A} Print the value that occurs more than n/2 times, or NONE if there is none.`,
    gen: (r, l) => { const n = sz(l, 1e5); const v = r.int(-9, 9); return fmtArr(Array.from({ length: n }, () => (l % 2 && r.next() < 0.7 ? v : r.int(-9, 9)))); },
    solve: (s) => { const [a] = arrIn(s); for (const [v, c] of counts(a)) if (2 * c > a.length) return String(v); return 'NONE'; },
    py: `${PYA}from collections import Counter\nv, c = Counter(a).most_common(1)[0]\nprint(v if 2 * c > n else "NONE")\n` },
  { slug: 'rotate-right', title: 'Rotate an array', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Then k (0 ≤ k ≤ 10^9). Rotate the array right by k positions and print it.`,
    gen: (r, l) => `${arr(r, l)}${r.int(0, 1e9)}\n`,
    solve: (s) => { const [a, [k]] = arrIn(s); const t = k! % a.length; return [...a.slice(a.length - t), ...a.slice(0, a.length - t)].join(' '); },
    py: `${PYA}k = int(d[n + 1]) % n\nprint(*(a[n - k:] + a[:n - k]))\n` },
  { slug: 'reverse-array', title: 'Reverse an array', difficulty: 'easy', tags: ['arrays'],
    statement: `${A} Print the elements in reverse order.`, gen: (r, l) => arr(r, l),
    solve: (s) => arrIn(s)[0].reverse().join(' '), py: `${PYA}print(*a[::-1])\n` },
  { slug: 'unique-sorted', title: 'Distinct values in order', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: `${A} Print the distinct values in increasing order.`, gen: (r, l) => arr(r, l, 1e5, -100, 100),
    solve: (s) => sorted([...new Set(arrIn(s)[0])]).join(' '), py: `${PYA}print(*sorted(set(a)))\n` },
  { slug: 'merge-sorted', title: 'Merge two sorted arrays', difficulty: 'easy', tags: ['arrays', 'two-pointers'],
    statement: 'Read n and n sorted integers, then m and m sorted integers (1 ≤ n, m ≤ 10^5, |values| ≤ 10^9). Print all n + m values in non-decreasing order.',
    gen: (r, l) => fmtArr(sorted(r.arr(sz(l, 1e5), -1e9, 1e9))) + fmtArr(sorted(r.arr(sz(l, 1e5), -1e9, 1e9))),
    solve: (s) => { const [a, rest] = arrIn(s); return sorted([...a, ...rest.slice(1)]).join(' '); },
    py: `${PYA}m = int(d[n + 1])\nb = list(map(int, d[n + 2:n + 2 + m]))\nout, i, j = [], 0, 0\nwhile i < n and j < m:\n    if a[i] <= b[j]:\n        out.append(a[i]); i += 1\n    else:\n        out.append(b[j]); j += 1\nprint(*(out + a[i:] + b[j:]))\n` },
  { slug: 'kth-smallest', title: 'k-th smallest element', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: `${A} Then k (1 ≤ k ≤ n). Print the k-th smallest element (duplicates count separately).`,
    gen: (r, l) => { const n = sz(l, 1e5); return `${fmtArr(r.arr(n, -1e9, 1e9))}${r.int(1, n)}\n`; },
    solve: (s) => { const [a, [k]] = arrIn(s); return String(sorted(a)[k! - 1]); }, py: `${PYA}k = int(d[n + 1])\nprint(sorted(a)[k - 1])\n` },
  { slug: 'median-lower', title: 'Lower median', difficulty: 'easy', tags: ['arrays', 'sorting'],
    statement: `${A} Print the element at position ⌊(n+1)/2⌋ of the sorted array (1-based).`, gen: (r, l) => arr(r, l),
    solve: (s) => { const [a] = arrIn(s); return String(sorted(a)[Math.floor((a.length + 1) / 2) - 1]); }, py: `${PYA}print(sorted(a)[(n + 1) // 2 - 1])\n` },
  { slug: 'mode', title: 'Most frequent value', difficulty: 'easy', tags: ['arrays', 'counting'],
    statement: `${A} Print the value that occurs most often; on a tie print the smallest such value.`, gen: (r, l) => arr(r, l, 1e5, -30, 30),
    solve: (s) => { let best = 0, bv = Infinity; for (const [v, c] of counts(arrIn(s)[0])) if (c > best || (c === best && v < bv)) (best = c), (bv = v); return String(bv); },
    py: `${PYA}from collections import Counter\nc = Counter(a)\nm = max(c.values())\nprint(min(v for v in c if c[v] == m))\n` },
  { slug: 'stock-max-profit', title: 'Best time to buy and sell', difficulty: 'easy', tags: ['arrays', 'greedy'],
    statement: 'Read n (1 ≤ n ≤ 10^5) and n prices (1 ≤ p_i ≤ 10^9). Buy once and sell later: print the maximum p_j − p_i over i < j, or 0 if no profit is possible.',
    gen: (r, l) => arr(r, l, 1e5, 1, 1e9),
    solve: (s) => { let lo = Infinity, b = 0; for (const x of arrIn(s)[0]) { b = Math.max(b, x - lo); lo = Math.min(lo, x); } return String(b); },
    py: `${PYA}lo, b = 10**18, 0\nfor x in a:\n    b = max(b, x - lo)\n    lo = min(lo, x)\nprint(b)\n` },
];
