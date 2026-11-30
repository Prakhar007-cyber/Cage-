/** bank/math.ts — 25 number-theory and arithmetic problems (see bank/index.ts for the format). */
import { type BankProblem, digits, ints, MOD, MODN, modpow, PY, sz, toks } from './index';

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
/** Trial division up to sqrt(n) for n ≤ 1e12: returns [prime, exponent] pairs. */
function factor(n: number): [number, number][] {
  const out: [number, number][] = [];
  for (let p = 2; p * p <= n; p++) {
    if (n % p) continue;
    let e = 0;
    while (n % p === 0) ((n /= p), e++);
    out.push([p, e]);
  }
  if (n > 1) out.push([n, 1]);
  return out;
}
const big = (level: number) =>
  [7, 91, 7919, 1_000_000_007, 999_999_999_989, 600_851_475_143][level]!;
const isqrt = (n: bigint) => {
  if (n < 2n) return n;
  let x = BigInt(Math.floor(Math.sqrt(Number(n))));
  while (x * x > n) x--;
  while ((x + 1n) * (x + 1n) <= n) x++;
  return x;
};
const fact = (n: number) => {
  const f = [1];
  for (let i = 1; i <= n; i++) f.push((f[i - 1]! * i) % MOD);
  return f;
};
const inv = (x: number) => Number(modpow(BigInt(x), MODN - 2n, MODN));
const mulmod = (a: number, b: number) => Number((BigInt(a) * BigInt(b)) % MODN);
const big18 = (level: number, r: { int: (a: number, b: number) => number }) =>
  level < 3
    ? String(r.int(1, 10 ** (level * 3 + 2)))
    : `${r.int(1, 10 ** Math.min(level * 2, 8))}${String(r.int(0, 999_999_999)).padStart(9, '0')}`;

// prettier-ignore
export const mathProblems: BankProblem[] = [
  { slug: 'gcd-lcm', title: 'GCD and LCM', difficulty: 'easy', tags: ['math'],
    statement: 'Read two integers a and b (1 ≤ a, b ≤ 10^6). Print gcd(a, b) and lcm(a, b) separated by a space.',
    gen: (r, l) => `${r.int(1, 10 ** (l + 1))} ${r.int(1, 10 ** (l + 1))}`,
    solve: (s) => { const [a, b] = ints(s); const g = gcd(a!, b!); return `${g} ${(a! / g) * b!}`; },
    py: `import math\na, b = map(int, input().split())\ng = math.gcd(a, b)\nprint(g, a // g * b)\n` },
  { slug: 'power-mod', title: 'Modular exponentiation', difficulty: 'easy', tags: ['math', 'fast-power'],
    statement: 'Read a (0 ≤ a ≤ 10^9) and b (0 ≤ b ≤ 10^18). Print a^b modulo 1000000007 (with 0^0 = 1).',
    gen: (r, l) => `${l === 0 ? 0 : r.int(0, 1e9)} ${big18(l, r)}`,
    solve: (s) => { const [a, b] = toks(s); return String(modpow(BigInt(a!), BigInt(b!), MODN)); },
    py: `a, b = map(int, input().split())\nprint(pow(a, b, 10**9 + 7))\n` },
  { slug: 'factorial-mod', title: 'Factorial modulo a prime', difficulty: 'easy', tags: ['math'],
    statement: 'Read n (0 ≤ n ≤ 10^6). Print n! modulo 1000000007.',
    gen: (r, l) => String(l === 0 ? 0 : r.int(1, sz(l, 1e6))),
    solve: (s) => String(fact(ints(s)[0]!).at(-1)),
    py: `n = int(input())\nf = 1\nfor i in range(2, n + 1):\n    f = f * i % 1000000007\nprint(f)\n` },
  { slug: 'fibonacci-mod', title: 'Fibonacci modulo a prime', difficulty: 'easy', tags: ['math', 'dp'],
    statement: 'F(0) = 0, F(1) = 1, F(n) = F(n-1) + F(n-2). Read n (0 ≤ n ≤ 10^6) and print F(n) modulo 1000000007.',
    gen: (r, l) => String(l === 0 ? 1 : r.int(2, sz(l, 1e6))),
    solve: (s) => { let [a, b] = [0, 1]; for (let i = 0; i < ints(s)[0]!; i++) [a, b] = [b, (a + b) % MOD]; return String(a); },
    py: `n = int(input())\na, b = 0, 1\nfor _ in range(n):\n    a, b = b, (a + b) % 1000000007\nprint(a)\n` },
  { slug: 'is-prime', title: 'Primality test', difficulty: 'easy', tags: ['math', 'primes'],
    statement: 'Read n (1 ≤ n ≤ 10^12). Print YES if n is prime, otherwise NO.',
    gen: (_r, l) => String(big(l)),
    solve: (s) => { const n = ints(s)[0]!; return n > 1 && factor(n).length === 1 && factor(n)[0]![1] === 1 ? 'YES' : 'NO'; },
    py: `n = int(input())\nok = n > 1\ni = 2\nwhile i * i <= n and ok:\n    if n % i == 0:\n        ok = False\n    i += 1\nprint("YES" if ok else "NO")\n` },
  { slug: 'count-primes', title: 'Counting primes', difficulty: 'easy', tags: ['math', 'primes', 'sieve'],
    statement: 'Read n (1 ≤ n ≤ 2·10^6). Print how many primes are ≤ n.',
    gen: (r, l) => String(r.int(1, sz(l, 2e6, 10))),
    solve: (s) => { const n = ints(s)[0]!; const c = new Uint8Array(n + 1); let k = 0; for (let i = 2; i <= n; i++) { if (c[i]) continue; k++; for (let j = i * i; j <= n; j += i) c[j] = 1; } return String(k); },
    py: `n = int(input())\ns = bytearray([1]) * (n + 1)\ns[0:2] = b"\\x00\\x00"[: min(2, n + 1)]\nfor i in range(2, int(n ** 0.5) + 1):\n    if s[i]:\n        s[i * i :: i] = bytearray(len(range(i * i, n + 1, i)))\nprint(sum(s))\n` },
  { slug: 'digit-sum', title: 'Sum of digits', difficulty: 'easy', tags: ['math', 'strings'],
    statement: 'Read a positive integer with up to 10^5 digits. Print the sum of its digits.',
    gen: (r, l) => digits(r, sz(l, 1e5)),
    solve: (s) => String([...s.trim()].reduce((t, c) => t + Number(c), 0)),
    py: `print(sum(map(int, input().strip())))\n` },
  { slug: 'reverse-number', title: 'Reverse the digits', difficulty: 'easy', tags: ['math', 'strings'],
    statement: 'Read n (1 ≤ n ≤ 10^18). Print the number formed by its digits in reverse order, without leading zeros.',
    gen: (r, l) => (l === 1 ? '1200' : big18(l, r)),
    solve: (s) => [...s.trim()].reverse().join('').replace(/^0+/, ''),
    py: `print(int(input().strip()[::-1]))\n` },
  { slug: 'palindrome-number', title: 'Palindromic number', difficulty: 'easy', tags: ['math', 'strings'],
    statement: 'Read n (1 ≤ n ≤ 10^18). Print YES if its decimal representation reads the same backwards, otherwise NO.',
    gen: (r, l) => { const h = digits(r, l + 2); return l % 2 ? h + [...h].reverse().join('') : h; },
    solve: (s) => (s.trim() === [...s.trim()].reverse().join('') ? 'YES' : 'NO'),
    py: `s = input().strip()\nprint("YES" if s == s[::-1] else "NO")\n` },
  { slug: 'count-divisors', title: 'Number of divisors', difficulty: 'easy', tags: ['math'],
    statement: 'Read n (1 ≤ n ≤ 10^12). Print the number of positive divisors of n.',
    gen: (r, l) => String(l === 5 ? 963761198400 : r.int(1, 10 ** (2 * l + 2))),
    solve: (s) => String(factor(ints(s)[0]!).reduce((t, [, e]) => t * (e + 1), 1)),
    py: `n = int(input())\nc = 0\ni = 1\nwhile i * i <= n:\n    if n % i == 0:\n        c += 1 if i * i == n else 2\n    i += 1\nprint(c)\n` },
  { slug: 'sum-of-divisors', title: 'Sum of divisors', difficulty: 'easy', tags: ['math'],
    statement: 'Read n (1 ≤ n ≤ 10^9). Print the sum of all positive divisors of n.',
    gen: (r, l) => String(l === 0 ? 28 : r.int(1, 10 ** (l + 4))),
    solve: (s) => String(factor(ints(s)[0]!).reduce((t, [p, e]) => { let sum = 0, pk = 1; for (let i = 0; i <= e; i++) (sum += pk), (pk *= p); return t * sum; }, 1)),
    py: `n = int(input())\nt = 0\ni = 1\nwhile i * i <= n:\n    if n % i == 0:\n        t += i\n        if i * i != n:\n            t += n // i\n    i += 1\nprint(t)\n` },
  { slug: 'binary-representation', title: 'Binary representation', difficulty: 'easy', tags: ['math', 'bits'],
    statement: 'Read n (0 ≤ n ≤ 10^18). Print n in base 2 without leading zeros (0 prints as 0).',
    gen: (r, l) => (l === 0 ? '0' : big18(l, r)),
    solve: (s) => BigInt(s.trim()).toString(2),
    py: `print(bin(int(input()))[2:])\n` },
  { slug: 'popcount', title: 'Counting set bits', difficulty: 'easy', tags: ['bits'],
    statement: 'Read n (0 ≤ n ≤ 10^18). Print the number of 1 bits in its binary representation.',
    gen: (r, l) => (l === 0 ? '0' : big18(l, r)),
    solve: (s) => String([...BigInt(s.trim()).toString(2)].filter((c) => c === '1').length),
    py: `print(bin(int(input())).count("1"))\n` },
  { slug: 'factorial-trailing-zeros', title: 'Trailing zeros of n!', difficulty: 'easy', tags: ['math'],
    statement: 'Read n (0 ≤ n ≤ 10^18). Print the number of trailing zeros of n! in base 10.',
    gen: (r, l) => (l === 0 ? '4' : big18(l, r)),
    solve: (s) => { let n = BigInt(s.trim()); let z = 0n; while (n > 0n) { n /= 5n; z += n; } return String(z); },
    py: `n = int(input())\nz = 0\nwhile n:\n    n //= 5\n    z += n\nprint(z)\n` },
  { slug: 'binomial-mod', title: 'Binomial coefficient modulo a prime', difficulty: 'medium', tags: ['math', 'combinatorics'],
    statement: 'Read n and r (0 ≤ r ≤ n ≤ 10^6). Print C(n, r) modulo 1000000007.',
    gen: (r, l) => { const n = l === 0 ? 5 : r.int(1, sz(l, 1e6)); return `${n} ${r.int(0, n)}`; },
    solve: (s) => { const [n, k] = ints(s); const f = fact(n!); return String(mulmod(f[n!]!, mulmod(inv(f[k!]!), inv(f[n! - k!]!)))); },
    py: `M = 10**9 + 7\nn, r = map(int, input().split())\nf = [1] * (n + 1)\nfor i in range(1, n + 1):\n    f[i] = f[i - 1] * i % M\nprint(f[n] * pow(f[r], M - 2, M) % M * pow(f[n - r], M - 2, M) % M)\n` },
  { slug: 'catalan-mod', title: 'Catalan numbers', difficulty: 'medium', tags: ['math', 'combinatorics'],
    statement: 'Read n (0 ≤ n ≤ 5·10^5). Print the n-th Catalan number C(2n, n) / (n + 1) modulo 1000000007.',
    gen: (r, l) => String(l === 0 ? 3 : r.int(1, sz(l, 5e5))),
    solve: (s) => { const n = ints(s)[0]!; const f = fact(2 * n); return String(mulmod(mulmod(f[2 * n]!, inv(f[n]!)), inv(mulmod(f[n]!, n + 1)))); },
    py: `M = 10**9 + 7\nn = int(input())\nf = [1] * (2 * n + 1)\nfor i in range(1, 2 * n + 1):\n    f[i] = f[i - 1] * i % M\nprint(f[2 * n] * pow(f[n] * f[n] % M * (n + 1) % M, M - 2, M) % M)\n` },
  { slug: 'collatz-steps', title: 'Collatz steps', difficulty: 'easy', tags: ['simulation'],
    statement: 'Read n (1 ≤ n ≤ 10^6). Repeatedly replace n by n/2 if even, else 3n+1. Print the number of steps until n becomes 1.',
    gen: (r, l) => String(l === 0 ? 6 : r.int(1, sz(l, 1e6))),
    solve: (s) => { let n = ints(s)[0]!; let k = 0; while (n !== 1) (n = n % 2 ? 3 * n + 1 : n / 2), k++; return String(k); },
    py: `n = int(input())\nk = 0\nwhile n != 1:\n    n = n // 2 if n % 2 == 0 else 3 * n + 1\n    k += 1\nprint(k)\n` },
  { slug: 'digital-root', title: 'Digital root', difficulty: 'easy', tags: ['math'],
    statement: 'Read a positive integer with up to 10^5 digits. Repeatedly sum its digits until one digit remains; print it.',
    gen: (r, l) => digits(r, sz(l, 1e5)),
    solve: (s) => { const t = [...s.trim()].reduce((a, c) => a + Number(c), 0); return String(1 + ((t - 1) % 9)); },
    py: `s = input().strip()\nwhile len(s) > 1:\n    s = str(sum(map(int, s)))\nprint(s)\n` },
  { slug: 'leap-years', title: 'Leap years in a range', difficulty: 'easy', tags: ['math'],
    statement: 'Read a and b (1 ≤ a ≤ b ≤ 10^9). Print how many Gregorian leap years y satisfy a ≤ y ≤ b.',
    gen: (r, l) => { const a = r.int(1, 10 ** (l + 3)); return `${a} ${a + r.int(0, 10 ** (l + 3))}`; },
    solve: (s) => { const [a, b] = ints(s); const f = (x: number) => Math.floor(x / 4) - Math.floor(x / 100) + Math.floor(x / 400); return String(f(b!) - f(a! - 1)); },
    py: `a, b = map(int, input().split())\nf = lambda x: x // 4 - x // 100 + x // 400\nprint(f(b) - f(a - 1))\n` },
  { slug: 'triangle-type', title: 'Classify a triangle', difficulty: 'easy', tags: ['geometry'],
    statement: 'Read three side lengths (1 ≤ a, b, c ≤ 10^9). Print invalid if they do not form a triangle with positive area, else equilateral, isosceles or scalene.',
    gen: (r, l) => [`5 5 5`, `3 4 5`, `2 2 3`, `1 2 3`, `${r.int(1, 1e9)} ${r.int(1, 1e9)} ${r.int(1, 1e9)}`, `1000000000 1000000000 1`][l]!,
    solve: (s) => { const [a, b, c] = ints(s).sort((x, y) => x - y); if (a! + b! <= c!) return 'invalid'; return a === c ? 'equilateral' : a === b || b === c ? 'isosceles' : 'scalene'; },
    py: `a, b, c = sorted(map(int, input().split()))\nif a + b <= c:\n    print("invalid")\nelif a == c:\n    print("equilateral")\nelif a == b or b == c:\n    print("isosceles")\nelse:\n    print("scalene")\n` },
  { slug: 'polygon-area', title: 'Polygon area (shoelace)', difficulty: 'medium', tags: ['geometry'],
    statement: 'Read n (3 ≤ n ≤ 10^5), then n points "x y" (|x|, |y| ≤ 10^4) of a simple polygon in order. Print twice its area, |Σ(x_i·y_{i+1} − x_{i+1}·y_i)|.',
    gen: (r, l) => { const n = sz(l, 1e5, 3); const pts = r.arr(n, 0, 359_999).sort((a, b) => a - b).map((t) => { const g = (t / 360_000) * 2 * Math.PI; const d = r.int(1, 10_000); return `${Math.round(d * Math.cos(g))} ${Math.round(d * Math.sin(g))}`; }); return `${n}\n${pts.join('\n')}\n`; },
    solve: (s) => { const t = ints(s); const n = t[0]!; let a = 0n; for (let i = 0; i < n; i++) { const j = (i + 1) % n; a += BigInt(t[1 + 2 * i]! * t[2 + 2 * j]! - t[1 + 2 * j]! * t[2 + 2 * i]!); } return String(a < 0n ? -a : a); },
    py: `${PY}n = int(d[0])\np = list(map(int, d[1:]))\nt = 0\nfor i in range(n):\n    j = (i + 1) % n\n    t += p[2 * i] * p[2 * j + 1] - p[2 * j] * p[2 * i + 1]\nprint(abs(t))\n` },
  { slug: 'euler-phi', title: "Euler's totient", difficulty: 'medium', tags: ['math', 'primes'],
    statement: 'Read n (1 ≤ n ≤ 10^12). Print φ(n), the count of 1 ≤ k ≤ n with gcd(k, n) = 1.',
    gen: (r, l) => String(l === 5 ? 999_999_999_989 : r.int(1, 10 ** (2 * l + 2))),
    solve: (s) => String(factor(ints(s)[0]!).reduce((t, [p, e]) => t * (p - 1) * p ** (e - 1), 1)),
    py: `n = int(input())\nr = n\ni = 2\nwhile i * i <= n:\n    if n % i == 0:\n        while n % i == 0:\n            n //= i\n        r -= r // i\n    i += 1\nif n > 1:\n    r -= r // n\nprint(r)\n` },
  { slug: 'prime-factorization', title: 'Prime factorization', difficulty: 'medium', tags: ['math', 'primes'],
    statement: 'Read n (2 ≤ n ≤ 10^12). Print its prime factorization as tokens p^e in increasing order of p, e.g. 2^3 3^1.',
    gen: (r, l) => String(l === 0 ? 360 : r.int(2, 10 ** (2 * l + 2))),
    solve: (s) => factor(ints(s)[0]!).map(([p, e]) => `${p}^${e}`).join(' '),
    py: `n = int(input())\nout = []\ni = 2\nwhile i * i <= n:\n    e = 0\n    while n % i == 0:\n        n //= i\n        e += 1\n    if e:\n        out.append(f"{i}^{e}")\n    i += 1\nif n > 1:\n    out.append(f"{n}^1")\nprint(" ".join(out))\n` },
  { slug: 'integer-sqrt', title: 'Integer square root', difficulty: 'easy', tags: ['math', 'binary-search'],
    statement: 'Read n (0 ≤ n ≤ 10^18). Print ⌊√n⌋.',
    gen: (r, l) => (l === 0 ? '15' : l === 5 ? '999999999999999999' : big18(l, r)),
    solve: (s) => String(isqrt(BigInt(s.trim()))),
    py: `import math\nprint(math.isqrt(int(input())))\n` },
  { slug: 'base-conversion', title: 'Base conversion', difficulty: 'easy', tags: ['math', 'strings'],
    statement: 'Read n (0 ≤ n ≤ 10^18) and b (2 ≤ b ≤ 36). Print n in base b using digits 0-9 then lowercase a-z.',
    gen: (r, l) => `${l === 0 ? 255 : big18(l, r)} ${l === 0 ? 16 : r.int(2, 36)}`,
    solve: (s) => { const [n, b] = toks(s); return BigInt(n!).toString(Number(b)); },
    py: `n, b = map(int, input().split())\nD = "0123456789abcdefghijklmnopqrstuvwxyz"\ns = ""\nwhile True:\n    s = D[n % b] + s\n    n //= b\n    if n == 0:\n        break\nprint(s)\n` },
];
