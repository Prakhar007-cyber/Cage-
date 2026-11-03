/**
 * explain.ts — Feature D: turns raw measurements into plain-English explanations.
 *
 * Pure functions only (no I/O), so every verdict type has a unit test. Used by the API response
 * and by `cage explain <id>`.
 */
import type { Verdict } from './verdict';
import { signalName } from './verdict';

export interface ExplainInput {
  verdict: Verdict;
  compileOutput: string | null;
  cpuLimitMs: number;
  memoryLimitMb: number;
  outputLimitKb: number;
  results: Array<{
    ord: number;
    verdict: Verdict;
    cpuMs: number;
    wallMs: number;
    memoryKb: number;
    exitCode: number | null;
    signal: number | null;
    reruns: number;
    detail: {
      stderr?: string;
      note?: string;
      check?: { message?: string; diff?: { line: number; expected: string; got: string } };
      cpuSamples?: number[];
    };
  }>;
}

export interface Explanation {
  summary: string;
  tests: Array<{ ord: number; verdict: Verdict; text: string; hint?: string }>;
}

/** Strips container-internal paths so users see `main.cpp:3:5: error` and nothing about /work. */
export function cleanCompileOutput(raw: string): string {
  return raw
    .replace(/\/work\//g, '')
    .replace(/\/usr\/(lib|include)\/[^\s:]*\//g, '<system>/')
    .replace(/\/tmp\/[^\s:]*/g, '<tmp>')
    .slice(0, 8000)
    .trim();
}

const mb = (kb: number) => `${(kb / 1024).toFixed(1)} MB`;

const SIGNAL_TEXT: Record<string, string> = {
  SIGSEGV: 'SIGSEGV (segmentation fault): the program accessed memory it does not own',
  SIGKILL: 'SIGKILL: the process was killed from outside (usually by the kernel or the judge)',
  SIGXFSZ: 'SIGXFSZ: the program tried to write a file larger than the allowed file size',
  SIGSYS: 'SIGSYS: the program made a system call that the sandbox seccomp policy forbids',
  SIGXCPU: 'SIGXCPU: the program used more CPU time than the hard limit',
  SIGFPE: 'SIGFPE: arithmetic error, most often an integer division by zero',
  SIGABRT: 'SIGABRT: the program aborted itself (failed assert, uncaught C++ exception, bad free)',
  SIGBUS: 'SIGBUS: invalid memory access (misaligned or past the end of a mapped file)',
  SIGILL: 'SIGILL: illegal instruction',
};

export function explainTest(t: ExplainInput['results'][number], input: ExplainInput) {
  const cpu = `CPU ${t.cpuMs} ms (limit ${input.cpuLimitMs} ms), wall ${t.wallMs} ms`;
  const mem = `peak memory ${mb(t.memoryKb)} (limit ${input.memoryLimitMb} MB)`;
  const sig = signalName(t.signal);
  const rerun =
    t.reruns > 0
      ? ` CPU time was near the limit, so it was re-run ${t.reruns} more time(s); the median of ${JSON.stringify(t.detail.cpuSamples ?? [])} ms was used.`
      : '';
  switch (t.verdict) {
    case 'AC':
      return { text: `Accepted. ${cpu}; ${mem}.${rerun}` };
    case 'WA': {
      const d = t.detail.check?.diff;
      const msg = t.detail.check?.message ? ` Checker says: ${t.detail.check.message}.` : '';
      const where = d
        ? ` First difference at line ${d.line}: expected "${d.expected}", got "${d.got}".`
        : '';
      return {
        text: `Wrong answer: the program finished normally but its output was judged incorrect.${where}${msg}`,
        hint: 'Check edge cases (empty input, maximum values, overflow) and the exact output format.',
      };
    }
    case 'TLE': {
      if (t.detail.note)
        return {
          text: `Time limit exceeded: ${t.detail.note}.`,
          hint: 'The judge had to stop the whole sandbox from outside.',
        };
      const blocked = t.cpuMs < input.cpuLimitMs * 0.5;
      return blocked
        ? {
            text: `Time limit exceeded on wall clock: ${cpu}. The program used little CPU, so it was waiting, not computing.`,
            hint: 'It was probably blocked reading input that never comes, sleeping, or deadlocked.',
          }
        : {
            text: `Time limit exceeded: ${cpu}.${rerun}`,
            hint: 'Your algorithm is likely too slow for the input size: look for a lower complexity, or an infinite loop.',
          };
    }
    case 'MLE':
      return {
        text: `Memory limit exceeded: ${mem}.${t.signal === 9 ? ' The process received SIGKILL: the cgroup memory limit was reached and the kernel OOM killer stopped it.' : ''}`,
        hint: 'Look for unbounded arrays, recursion that stores too much, or containers that grow without limit.',
      };
    case 'OLE':
      return {
        text: `Output limit exceeded: the program wrote more than ${input.outputLimitKb} KB to stdout, so it was stopped.`,
        hint: 'Remove debug printing, or check for a loop that prints forever.',
      };
    case 'RE': {
      if (t.detail.note)
        return {
          text: `Runtime error: ${t.detail.note}.`,
          hint: 'Do not signal or interfere with other processes.',
        };
      const why = sig
        ? (SIGNAL_TEXT[sig] ?? `terminated by ${sig}`)
        : `exited with code ${t.exitCode}`;
      const err = t.detail.stderr
        ? ` Last stderr: ${t.detail.stderr.trim().split('\n').slice(-3).join(' | ').slice(0, 300)}`
        : '';
      const hint =
        sig === 'SIGSEGV'
          ? 'Typical causes: out-of-bounds array index, null pointer, or very deep recursion (stack overflow).'
          : sig === 'SIGSYS'
            ? 'Judge programs only need to read stdin and write stdout; process tracing, mounting and similar calls are blocked.'
            : 'Check for uncaught exceptions and make sure main returns 0.';
      return { text: `Runtime error: ${why}.${err}`, hint };
    }
    case 'IE':
      return {
        text: 'Internal error: the judge could not evaluate this test (not your fault).',
        hint: 'Resubmit; if it repeats, report it.',
      };
    case 'CE':
      return { text: 'Compilation error.' };
  }
}

export function explain(input: ExplainInput): Explanation {
  if (input.verdict === 'CE') {
    return {
      summary: `Compilation error. Compiler output (paths cleaned):\n${input.compileOutput ?? ''}`,
      tests: [],
    };
  }
  const tests = input.results.map((t) => ({
    ord: t.ord,
    verdict: t.verdict,
    ...explainTest(t, input),
  }));
  const failing = tests.find((t) => t.verdict !== 'AC');
  const summary = failing
    ? `${input.verdict} on test ${failing.ord}: ${failing.text}`
    : `Accepted on all ${tests.length} tests.`;
  return { summary, tests };
}
