/**
 * steps.ts � the two sandbox steps judge.ts delegates: compiling, and running checkers.
 *
 * compile(): runs the language's compile command with generous, problem-independent limits and
 *            returns cleaned compiler output (internal paths stripped) for the CE explanation.
 * runCheckers(): built-in checkers run on the host (pure string comparison). A custom checker is
 *            problem-setter code, so it is compiled once per submission and run inside its OWN
 *            sandbox container with `checker in_N exp_N out_N`; exit 0 = AC, 1 = WA, else IE.
 */
import { COMPILE_LIMITS, getLanguage, runCommand, type Language } from '../languages';

/** Checkers run in a 768 MB container (COMPILE_LIMITS); a JVM checker gets this heap. */
const CHECKER_HEAP_MB = 512;
import type { RunResult } from '../sandbox/protocol';
import { execBatch, setMemory, type Container } from '../sandbox/sandbox';
import { checkBuiltin, type CheckerConfig, type CheckResult } from './checkers';
import { cleanCompileOutput } from './explain';
import type { JudgeOptions, Testcase } from './judge';

export async function compile(c: Container, cmd: string[], files: Record<string, string>) {
  await setMemory(c, COMPILE_LIMITS.memoryMb);
  const [r] = await execBatch(c, {
    files,
    stopOnFailure: true,
    runs: [
      {
        id: 'compile',
        cmd,
        stdin: '',
        cpuKillS: COMPILE_LIMITS.cpuMs / 1000,
        wallLimitS: COMPILE_LIMITS.wallMs / 1000,
        outputLimitBytes: COMPILE_LIMITS.outputKb * 1024,
        stderrLimitBytes: COMPILE_LIMITS.outputKb * 1024,
      },
    ],
  });
  if (!r) return { failed: true, output: 'compiler produced no result', cpuMs: 0 };
  const failed = r.exitCode !== 0 || r.signal !== null || r.wallTimeout;
  let output = cleanCompileOutput(`${r.stdout}${r.stderr}`);
  if (r.wallTimeout || r.signal === 24) output = `compilation exceeded its time limit\n${output}`;
  if (r.oomKilled) output = `compilation exceeded its memory limit\n${output}`;
  return { failed, output, cpuMs: r.cpuMs };
}

/** Built-in checkers run on the host; a custom checker runs in its own sandbox container. */
export async function runCheckers(
  cfg: CheckerConfig,
  pending: Array<{ t: Testcase; r: RunResult }>,
  opts: JudgeOptions,
  getChecker: () => Container | null,
  setChecker: (c: Container) => void,
): Promise<Array<CheckResult | undefined>> {
  if (cfg.mode !== 'custom') {
    return pending.map((p) =>
      p.r.exitCode === 0 && !p.r.outputExceeded
        ? checkBuiltin(cfg, p.t.expected, p.r.stdout)
        : undefined,
    );
  }
  const ok = pending.filter(
    (p) => p.r.exitCode === 0 && p.r.signal === null && !p.r.outputExceeded,
  );
  if (ok.length === 0) return pending.map(() => undefined);
  const lang: Language = getLanguage(cfg.language);
  let checker = getChecker();
  const files: Record<string, string> = {};
  if (!checker) {
    checker = await opts.provider.acquire(lang, {
      memoryMb: COMPILE_LIMITS.memoryMb,
      role: 'checker',
      taskId: opts.taskId,
    });
    setChecker(checker);
    files[lang.sourceFile] = cfg.source;
    if (lang.compile) {
      const ce = await compile(checker, lang.compile, files);
      if (ce.failed)
        return pending.map(() => ({
          ok: false,
          checkerError: true,
          message: 'checker failed to compile',
        }));
      delete files[lang.sourceFile];
    }
    await setMemory(checker, 256);
  }
  for (const p of ok) {
    files[`in_${p.t.ord}`] = p.t.input;
    files[`exp_${p.t.ord}`] = p.t.expected;
    files[`out_${p.t.ord}`] = p.r.stdout;
  }
  const res = await execBatch(checker, {
    files,
    stopOnFailure: false,
    runs: ok.map((p) => ({
      id: String(p.t.ord),
      cmd: [
        ...runCommand(lang, CHECKER_HEAP_MB),
        `in_${p.t.ord}`,
        `exp_${p.t.ord}`,
        `out_${p.t.ord}`,
      ],
      stdin: '',
      cpuKillS: 5,
      wallLimitS: 10,
      outputLimitBytes: 4096,
    })),
  });
  return pending.map((p) => {
    const r = res.find((x) => x.id === String(p.t.ord));
    if (!r) return undefined;
    const message = r.stdout.split('\n')[0]?.slice(0, 200) || undefined;
    if (r.exitCode === 0) return { ok: true, ...(message ? { message } : {}) };
    if (r.exitCode === 1) return { ok: false, ...(message ? { message } : {}) };
    return {
      ok: false,
      checkerError: true,
      message: `checker exited with ${r.exitCode ?? r.signal}`,
    };
  });
}
