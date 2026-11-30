/** bank/strings2.ts — 25 string problems: big numbers, rotations, periods, wildcards, roman numerals. */
import { type BankProblem, digits, type Rng, sz } from './index';

const S = 'Read a string s of 1 to 10^5 lowercase letters.';
const lines = (s: string) => s.split('\n').map((x) => x.trim());
const one = (s: string) => lines(s)[0]!;
const words = (r: Rng, n: number, alpha = 'abc') =>
  Array.from({ length: n }, () => r.str(r.int(1, 4), alpha)).join(' ');
const PY1 = 's = input().strip()\n';
const PY2 = 'import sys\nL = sys.stdin.read().split("\\n")\ns, t = L[0].strip(), L[1].strip()\n';
const ROMAN: [number, string][] = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];
const toRoman = (n: number) =>
  ROMAN.reduce((out, [v, sym]) => {
    while (n >= v) ((out += sym), (n -= v));
    return out;
  }, '');
function lcsTable(a: string, b: string, same: boolean): number {
  let prev = new Array<number>(b.length + 1).fill(0),
    best = 0;
  for (const c of a) {
    const cur = [0];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = c === b[j - 1] ? prev[j - 1]! + 1 : same ? 0 : Math.max(prev[j]!, cur[j - 1]!);
      best = Math.max(best, cur[j]!);
    }
    prev = cur;
  }
  return same ? best : prev[b.length]!;
}

// prettier-ignore
export const stringProblems2: BankProblem[] = [
  { slug: 'add-big-numbers', title: 'Adding big numbers', difficulty: 'easy', tags: ['strings', 'big-numbers'],
    statement: 'Read two non-negative integers with up to 1000 digits each, on separate lines. Print their sum.',
    gen: (r, l) => `${digits(r, sz(l, 1000))}\n${digits(r, sz(l, 1000))}\n`,
    solve: (s) => String(BigInt(lines(s)[0]!) + BigInt(lines(s)[1]!)),
    py: `import sys\na = sys.stdin.read().split()\nx, y = a[0][::-1], a[1][::-1]\nout, c = [], 0\nfor i in range(max(len(x), len(y))):\n    d = c + (int(x[i]) if i < len(x) else 0) + (int(y[i]) if i < len(y) else 0)\n    out.append(d % 10)\n    c = d // 10\nif c:\n    out.append(c)\nprint("".join(map(str, out[::-1])))\n` },
  { slug: 'multiply-big-numbers', title: 'Multiplying big numbers', difficulty: 'medium', tags: ['strings', 'big-numbers'],
    statement: 'Read two non-negative integers with up to 500 digits each, on separate lines. Print their product.',
    gen: (r, l) => `${digits(r, sz(l, 500))}\n${l === 0 ? '0' : digits(r, sz(l, 500))}\n`,
    solve: (s) => String(BigInt(lines(s)[0]!) * BigInt(lines(s)[1]!)),
    py: `import sys\nsys.set_int_max_str_digits(0)\na = sys.stdin.read().split()\nprint(int(a[0]) * int(a[1]))\n` },
  { slug: 'compare-big-numbers', title: 'Comparing big numbers', difficulty: 'easy', tags: ['strings', 'big-numbers'],
    statement: 'Read two positive integers with up to 10^5 digits each, on separate lines (no leading zeros). Print <, > or = comparing the first with the second.',
    gen: (r, l) => { const a = digits(r, sz(l, 1e5)); const b = l % 3 === 0 ? a : l % 3 === 1 ? digits(r, a.length) : digits(r, Math.max(1, a.length - 1)); return `${a}\n${b}\n`; },
    solve: (s) => { const [a, b] = lines(s) as [string, string]; return a.length !== b.length ? (a.length < b.length ? '<' : '>') : a === b ? '=' : a < b ? '<' : '>'; },
    py: `import sys\nsys.set_int_max_str_digits(0)\na = sys.stdin.read().split()\nx, y = int(a[0]), int(a[1])\nprint("<" if x < y else ">" if x > y else "=")\n` },
  { slug: 'count-palindromic-substrings', title: 'Count palindromic substrings', difficulty: 'medium', tags: ['strings'],
    statement: 'Read a string of 1 to 1000 lowercase letters. Print how many of its substrings (counted by position) are palindromes.', gen: (r, l) => r.str(sz(l, 1000), 'ab'),
    solve: (s) => { const t = one(s); let c = 0; for (let m = 0; m < 2 * t.length - 1; m++) { let i = m >> 1, j = i + (m & 1); while (i >= 0 && j < t.length && t[i] === t[j]) i--, j++, c++; } return String(c); },
    py: `${PY1}n = len(s)\np = [[False] * n for _ in range(n)]\nc = 0\nfor i in range(n - 1, -1, -1):\n    for j in range(i, n):\n        if s[i] == s[j] and (j - i < 2 or p[i + 1][j - 1]):\n            p[i][j] = True\n            c += 1\nprint(c)\n` },
  { slug: 'min-insertions-palindrome', title: 'Fewest insertions to a palindrome', difficulty: 'hard', tags: ['strings', 'dp'],
    statement: 'Read a string of 1 to 500 lowercase letters. Print the minimum number of letters to insert (anywhere) to make it a palindrome.', gen: (r, l) => r.str(sz(l, 500), 'abc'),
    solve: (s) => { const t = one(s); return String(t.length - lcsTable(t, [...t].reverse().join(''), false)); },
    py: `${PY1}n = len(s)\nd = [[0] * n for _ in range(n)]\nfor ln in range(2, n + 1):\n    for i in range(n - ln + 1):\n        j = i + ln - 1\n        d[i][j] = d[i + 1][j - 1] if s[i] == s[j] else 1 + min(d[i + 1][j], d[i][j - 1])\nprint(d[0][n - 1] if n else 0)\n` },
  { slug: 'longest-common-substring', title: 'Longest common substring', difficulty: 'medium', tags: ['strings', 'dp'],
    statement: 'Read two lines s and t (1 to 500 lowercase letters each). Print the length of the longest string that is a contiguous substring of both.',
    gen: (r, l) => `${r.str(sz(l, 500), 'ab')}\n${r.str(sz(l, 500), 'ab')}\n`,
    solve: (s) => String(lcsTable(lines(s)[0]!, lines(s)[1]!, true)),
    py: `${PY2}b = 0\nfor i in range(len(s)):\n    for j in range(i + b + 1, len(s) + 1):\n        if s[i:j] in t:\n            b = j - i\n        else:\n            break\nprint(b)\n` },
  { slug: 'distinct-letters', title: 'Distinct letters', difficulty: 'easy', tags: ['strings'],
    statement: `${S} Print how many different letters it contains.`, gen: (r, l) => r.str(sz(l, 1e5), 'abcdefghij'),
    solve: (s) => String(new Set(one(s)).size), py: `${PY1}print(len(set(s)))\n` },
  { slug: 'smallest-rotation', title: 'Lexicographically smallest rotation', difficulty: 'medium', tags: ['strings'],
    statement: 'Read a string of 1 to 2000 lowercase letters. Print its lexicographically smallest rotation.', gen: (r, l) => r.str(sz(l, 2000), 'ab'),
    solve: (s) => { const t = one(s); let b = t; for (let i = 1; i < t.length; i++) { const c = t.slice(i) + t.slice(0, i); if (c < b) b = c; } return b; },
    py: `${PY1}print(min(s[i:] + s[:i] for i in range(len(s))))\n` },
  { slug: 'string-period', title: 'Smallest period', difficulty: 'medium', tags: ['strings', 'prefix-function'],
    statement: 'Read a string of 1 to 5000 lowercase letters. Print the smallest p ≥ 1 such that s_i = s_{i+p} for every valid i.',
    gen: (r, l) => { const u = r.str(r.int(1, 4), 'ab'); return (u.repeat(sz(l, 5000)).slice(0, sz(l, 5000)) + (l === 5 ? 'b' : '')).slice(0, 5000); },
    solve: (s) => { const t = one(s); const pi = [0]; for (let i = 1; i < t.length; i++) { let k = pi[i - 1]!; while (k && t[i] !== t[k]) k = pi[k - 1]!; pi.push(t[i] === t[k] ? k + 1 : k); } return String(t.length - pi.at(-1)!); },
    py: `${PY1}n = len(s)\nprint(next(p for p in range(1, n + 1) if s[p:] == s[:n - p]))\n` },
  { slug: 'binary-add', title: 'Adding binary numbers', difficulty: 'easy', tags: ['strings', 'bits'],
    statement: 'Read two binary numbers (1 to 10^4 digits, no leading zeros except the number 0) on separate lines. Print their sum in binary.',
    gen: (r, l) => `1${r.str(sz(l, 1e4) - 1, '01')}\n${l === 0 ? '0' : '1' + r.str(sz(l, 1e4) - 1, '01')}\n`,
    solve: (s) => (BigInt(`0b${lines(s)[0]}`) + BigInt(`0b${lines(s)[1]}`)).toString(2),
    py: `import sys\nsys.set_int_max_str_digits(0)\na = sys.stdin.read().split()\nprint(bin(int(a[0], 2) + int(a[1], 2))[2:])\n` },
  { slug: 'swap-case', title: 'Swap the case', difficulty: 'easy', tags: ['strings'],
    statement: 'Read a string of 1 to 10^5 English letters. Print it with lower case turned into upper case and vice versa.', gen: (r, l) => r.str(sz(l, 1e5), 'abcXYZ'),
    solve: (s) => [...one(s)].map((c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase())).join(''), py: `${PY1}print(s.swapcase())\n` },
  { slug: 'remove-repeated-letters', title: 'Keep first occurrences', difficulty: 'easy', tags: ['strings', 'hashing'],
    statement: `${S} Delete every letter that already appeared earlier and print what remains.`, gen: (r, l) => r.str(sz(l, 1e5)),
    solve: (s) => [...new Set(one(s))].join(''), py: `${PY1}print("".join(dict.fromkeys(s)))\n` },
  { slug: 'sort-letters', title: 'Sort the letters', difficulty: 'easy', tags: ['strings', 'sorting'],
    statement: `${S} Print its letters in alphabetical order.`, gen: (r, l) => r.str(sz(l, 1e5)),
    solve: (s) => [...one(s)].sort().join(''), py: `${PY1}print("".join(sorted(s)))\n` },
  { slug: 'letter-frequencies', title: 'Letter frequency table', difficulty: 'easy', tags: ['strings', 'counting'],
    statement: `${S} For every letter that occurs, in alphabetical order, print the letter and its count, all separated by spaces (e.g. a 3 b 1).`, gen: (r, l) => r.str(sz(l, 1e5), 'aeiouxyz'),
    solve: (s) => { const m = new Map<string, number>(); for (const c of one(s)) m.set(c, (m.get(c) ?? 0) + 1); return [...m].sort(([a], [b]) => (a < b ? -1 : 1)).map(([c, k]) => `${c} ${k}`).join(' '); },
    py: `${PY1}from collections import Counter\nprint(" ".join(f"{c} {k}" for c, k in sorted(Counter(s).items())))\n` },
  { slug: 'longest-letter-run', title: 'Longest run of one letter', difficulty: 'easy', tags: ['strings'],
    statement: `${S} Print the length of its longest block of identical consecutive letters.`, gen: (r, l) => r.str(sz(l, 1e5), 'ab'),
    solve: (s) => String((one(s).match(/(.)\1*/g) ?? []).reduce((b, x) => Math.max(b, x.length), 0)),
    py: `${PY1}b = c = 1\nfor i in range(1, len(s)):\n    c = c + 1 if s[i] == s[i - 1] else 1\n    b = max(b, c)\nprint(b)\n` },
  { slug: 'count-unique-words', title: 'Distinct words', difficulty: 'easy', tags: ['strings', 'hashing'],
    statement: 'Read one line of lowercase words separated by single spaces (at most 10^5 characters). Print the number of different words.', gen: (r, l) => words(r, sz(l, 2e4)),
    solve: (s) => String(new Set(one(s).split(' ')).size), py: `print(len(set(input().split())))\n` },
  { slug: 'is-rotation', title: 'Rotation check', difficulty: 'easy', tags: ['strings'],
    statement: 'Read two lines s and t of equal length (1 to 10^5 lowercase letters). Print YES if t is a rotation of s, otherwise NO.',
    gen: (r, l) => { const s = r.str(sz(l, 1e5), 'ab'); const k = r.int(0, s.length - 1); const t = s.slice(k) + s.slice(0, k); return `${s}\n${l % 2 ? t : [...t].reverse().join('')}\n`; },
    solve: (s) => { const [a, b] = lines(s) as [string, string]; return a.length === b.length && (a + a).includes(b) ? 'YES' : 'NO'; },
    py: `${PY2}print("YES" if len(s) == len(t) and t in s + s else "NO")
` },
  { slug: 'interleaving-strings', title: 'Interleaving strings', difficulty: 'hard', tags: ['strings', 'dp'],
    statement: 'Read three lines a, b, c (a and b: 1 to 100 letters; c: any length up to 200). Print YES if c can be formed by merging a and b while keeping each one\'s letter order, otherwise NO.',
    gen: (r, l) => { const a = r.str(sz(l, 100), 'ab'), b = r.str(sz(l, 100), 'ab'); let i = 0, j = 0, c = ''; while (i < a.length || j < b.length) c += (j >= b.length || (i < a.length && r.next() < 0.5)) ? a[i++] : b[j++]; return `${a}\n${b}\n${l % 2 ? c : c.slice(1) + 'a'}\n`; },
    solve: (s) => { const [a, b, c] = lines(s) as [string, string, string]; if (a.length + b.length !== c.length) return 'NO'; let dp = Array.from({ length: b.length + 1 }, (_, j) => b.slice(0, j) === c.slice(0, j)); for (let i = 1; i <= a.length; i++) { const nd = [dp[0]! && a[i - 1] === c[i - 1]]; for (let j = 1; j <= b.length; j++) nd[j] = (dp[j]! && a[i - 1] === c[i + j - 1]) || (nd[j - 1]! && b[j - 1] === c[i + j - 1]); dp = nd; } return dp[b.length] ? 'YES' : 'NO'; },
    py: `import sys\nfrom functools import lru_cache\nsys.setrecursionlimit(10000)\na, b, c = sys.stdin.read().split()[:3]\n@lru_cache(None)\ndef f(i, j):\n    if i == len(a) and j == len(b):\n        return True\n    k = i + j\n    return (i < len(a) and a[i] == c[k] and f(i + 1, j)) or (j < len(b) and b[j] == c[k] and f(i, j + 1))\nprint("YES" if len(a) + len(b) == len(c) and f(0, 0) else "NO")\n` },
  { slug: 'wildcard-match', title: 'Wildcard matching', difficulty: 'hard', tags: ['strings', 'dp'],
    statement: 'Read a pattern (1 to 200 characters from a, b, ? and *) and a text (1 to 200 letters a/b) on separate lines. ? matches one letter and * any sequence (possibly empty). Print YES if the whole text matches, otherwise NO.',
    gen: (r, l) => { const t = r.str(sz(l, 200), 'ab'); const p = [...t].map((c) => (r.next() < 0.2 ? '?' : r.next() < 0.1 ? '*' : c)).join(''); return `${l % 2 ? p : p + 'b'}\n${t}\n`; },
    solve: (s) => { const [p, t] = lines(s) as [string, string]; let dp = [true, ...Array<boolean>(t.length).fill(false)]; for (const c of p) { const nd = [dp[0]! && c === '*']; for (let j = 1; j <= t.length; j++) nd[j] = c === '*' ? dp[j]! || nd[j - 1]! : dp[j - 1]! && (c === '?' || c === t[j - 1]); dp = nd; } return dp[t.length] ? 'YES' : 'NO'; },
    py: `${PY2}import fnmatch\nprint("YES" if fnmatch.fnmatchcase(t, s) else "NO")\n` },
  { slug: 'min-flips-alternating', title: 'Make it alternate', difficulty: 'easy', tags: ['strings', 'greedy'],
    statement: 'Read a binary string of 1 to 10^5 characters. Print the minimum number of characters to flip so that no two neighbours are equal.', gen: (r, l) => r.str(sz(l, 1e5), '01'),
    solve: (s) => { const t = one(s); let x = 0; for (let i = 0; i < t.length; i++) if (Number(t[i]) !== i % 2) x++; return String(Math.min(x, t.length - x)); },
    py: `${PY1}a = sum(c != "01"[i % 2] for i, c in enumerate(s))\nb = sum(c != "10"[i % 2] for i, c in enumerate(s))\nprint(min(a, b))\n` },
  { slug: 'count-binary-substrings', title: 'Balanced binary blocks', difficulty: 'medium', tags: ['strings'],
    statement: 'Read a binary string of 1 to 10^5 characters. Count the substrings that consist of k zeros followed by k ones, or k ones followed by k zeros (k ≥ 1).', gen: (r, l) => r.str(sz(l, 1e5), '01'),
    solve: (s) => { const g = (one(s).match(/0+|1+/g) ?? []).map((x) => x.length); let c = 0; for (let i = 1; i < g.length; i++) c += Math.min(g[i]!, g[i - 1]!); return String(c); },
    py: `${PY1}from itertools import groupby\ng = [len(list(x)) for _, x in groupby(s)]\nprint(sum(min(g[i], g[i - 1]) for i in range(1, len(g))))\n` },
  { slug: 'longest-word', title: 'Longest word', difficulty: 'easy', tags: ['strings'],
    statement: 'Read one line of lowercase words separated by single spaces (at most 10^5 characters). Print the longest word; on a tie, the first one.', gen: (r, l) => words(r, sz(l, 2e4), 'abcdefgh'),
    solve: (s) => one(s).split(' ').reduce((b, w) => (w.length > b.length ? w : b), ''), py: `w = input().split()\nprint(max(w, key=len))\n` },
  { slug: 'roman-to-integer', title: 'Roman numeral to integer', difficulty: 'easy', tags: ['strings', 'math'],
    statement: 'Read a valid Roman numeral for a number between 1 and 3999. Print the number.', gen: (r, l) => toRoman(l === 5 ? 3999 : r.int(1, 3999)),
    solve: (s) => { const t = one(s); const v = (c: string) => ROMAN.find(([, x]) => x === c)![0]; let n = 0; for (let i = 0; i < t.length; i++) n += v(t[i]!) < v(t[i + 1] ?? 'I') && i + 1 < t.length ? -v(t[i]!) : v(t[i]!); return String(n); },
    py: `${PY1}v = {"I": 1, "V": 5, "X": 10, "L": 50, "C": 100, "D": 500, "M": 1000}\nn = 0\nfor i, c in enumerate(s):\n    n += -v[c] if i + 1 < len(s) and v[c] < v[s[i + 1]] else v[c]\nprint(n)\n` },
  { slug: 'integer-to-roman', title: 'Integer to Roman numeral', difficulty: 'easy', tags: ['strings', 'math'],
    statement: 'Read n (1 ≤ n ≤ 3999). Print it as a Roman numeral.', gen: (r, l) => String(l === 5 ? 3888 : r.int(1, 3999)),
    solve: (s) => toRoman(Number(one(s))),
    py: `n = int(input())\nout = ""\nfor d, (one, five, ten) in zip([1000, 100, 10, 1], ["M??", "CDM", "XLC", "IVX"]):\n    q, n = divmod(n, d)\n    out += ["", one, one * 2, one * 3, one + five, five, five + one, five + one * 2, five + one * 3, one + ten][q]\nprint(out)\n` },
  { slug: 'count-distinct-substrings', title: 'Distinct substrings', difficulty: 'medium', tags: ['strings', 'hashing'],
    statement: 'Read a string of 1 to 300 lowercase letters. Print how many different non-empty substrings it has.', gen: (r, l) => r.str(sz(l, 300), 'abc'),
    solve: (s) => { const t = one(s); const set = new Set<string>(); for (let i = 0; i < t.length; i++) for (let j = i + 1; j <= t.length; j++) set.add(t.slice(i, j)); return String(set.size); },
    py: `${PY1}n = len(s)\nsa = sorted(range(n), key=lambda i: s[i:])\nlcp = 0\nfor k in range(1, n):\n    a, b = s[sa[k - 1]:], s[sa[k]:]\n    m = 0\n    while m < min(len(a), len(b)) and a[m] == b[m]:\n        m += 1\n    lcp += m\nprint(n * (n + 1) // 2 - lcp)\n` },
];
