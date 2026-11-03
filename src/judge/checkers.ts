/**
 * checkers.ts — decides whether a program's output is correct.
 *
 * Built-in modes run on the host (they are pure string functions over already-captured output):
 *   exact  : byte-exact after normalising CRLF and trailing newlines at the very end
 *   tokens : whitespace-insensitive token comparison (the usual competitive-programming default)
 *   float  : like tokens, but numeric tokens may differ by an absolute OR relative epsilon
 *   custom : a problem-setter program; it runs inside a sandbox (see judge.ts), not here.
 */
import { z } from 'zod';

export const checkerSchema = z.discriminatedUnion('mode', [
  z.object({ mode: z.literal('exact') }),
  z.object({ mode: z.literal('tokens') }),
  z.object({ mode: z.literal('float'), epsilon: z.number().positive().max(1).default(1e-6) }),
  z.object({
    mode: z.literal('custom'),
    language: z.enum(['python', 'cpp']),
    source: z
      .string()
      .min(1)
      .max(64 * 1024),
  }),
]);
export type CheckerConfig = z.infer<typeof checkerSchema>;

export interface LineDiff {
  line: number;
  expected: string;
  got: string;
}

export interface CheckResult {
  ok: boolean;
  message?: string;
  diff?: LineDiff;
  /** The custom checker itself crashed or misbehaved: verdict IE, never the user's fault. */
  checkerError?: boolean;
}

const MAX_SNIPPET = 120;
const snip = (s: string) => (s.length > MAX_SNIPPET ? `${s.slice(0, MAX_SNIPPET)}…` : s);

const normalize = (s: string) => s.replace(/\r\n/g, '\n').replace(/\n+$/, '');
const tokens = (s: string) => s.split(/\s+/).filter(Boolean);

/** First differing line (1-based), with both sides truncated so huge outputs stay safe to show. */
export function firstDiff(expected: string, got: string): LineDiff | undefined {
  const e = normalize(expected).split('\n');
  const g = normalize(got).split('\n');
  const n = Math.max(e.length, g.length);
  for (let i = 0; i < n; i++) {
    const a = (e[i] ?? '').trimEnd();
    const b = (g[i] ?? '').trimEnd();
    if (a !== b || (e[i] === undefined) !== (g[i] === undefined)) {
      return {
        line: i + 1,
        expected: e[i] === undefined ? '<end of output>' : snip(a),
        got: g[i] === undefined ? '<end of output>' : snip(b),
      };
    }
  }
  return undefined;
}

function floatEqual(a: string, b: string, eps: number): boolean {
  const x = Number(a);
  const y = Number(b);
  const numeric = a.trim() !== '' && b.trim() !== '' && Number.isFinite(x) && Number.isFinite(y);
  if (!numeric) return a === b;
  const diff = Math.abs(x - y);
  return diff <= eps || diff <= eps * Math.max(Math.abs(x), Math.abs(y));
}

export function checkBuiltin(cfg: CheckerConfig, expected: string, got: string): CheckResult {
  let ok: boolean;
  if (cfg.mode === 'exact') {
    ok = normalize(expected) === normalize(got);
  } else if (cfg.mode === 'tokens' || cfg.mode === 'float') {
    const e = tokens(expected);
    const g = tokens(got);
    const eps = cfg.mode === 'float' ? cfg.epsilon : 0;
    ok =
      e.length === g.length &&
      e.every((t, i) => (cfg.mode === 'float' ? floatEqual(t, g[i]!, eps) : t === g[i]));
    if (!ok && e.length !== g.length) {
      return {
        ok,
        message: `expected ${e.length} tokens, got ${g.length}`,
        diff: firstDiff(expected, got),
      };
    }
  } else {
    throw new Error('custom checkers run in the sandbox, not checkBuiltin');
  }
  return ok ? { ok } : { ok, diff: firstDiff(expected, got) };
}
