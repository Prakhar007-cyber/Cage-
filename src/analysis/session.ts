/**
 * session.ts — runs ONE program (submission, reference or generator) on many inputs.
 *
 * The program gets its own hardened sandbox container, exactly like judging: compiled once,
 * memory shrunk to its limit, then inputs are sent in batches per `docker exec`. The container
 * is destroyed on close(). Three sessions never share a container, so the submission cannot see
 * or tamper with the reference solution or the generator (both are problem-setter secrets).
 */
import { COMPILE_LIMITS, getLanguage, runCommand, type Language } from '../languages';
import type { RunResult, RunSpec } from '../sandbox/protocol';
import { execBatch, setMemory, type Container, type SandboxProvider } from '../sandbox/sandbox';
import { compile } from '../judge/steps';
import { cpuKillSeconds, wallLimitSeconds } from '../judge/timing';

export interface ProgramSource {
  language: string;
  source: string;
}

export interface SessionLimits {
  cpuMs: number;
  memoryMb: number;
  outputBytes: number;
}

/** A user-level failure (does not compile, reference crashes...): retrying will not help. */
export class AnalysisError extends Error {}

const SUPERVISOR_HEADROOM_MB = 32;
/** Runs per `docker exec`; amortises exec latency like judge batches do. */
export const RUNS_PER_EXEC = 24;

export class ProgramSession {
  private files: Record<string, string> | undefined;

  private constructor(
    readonly name: string,
    readonly lang: Language,
    private readonly c: Container,
    private readonly provider: SandboxProvider,
    readonly limits: SessionLimits,
    /** The problem's own memory limit (before runtime overhead): the JVM heap size. */
    private readonly heapMb: number,
  ) {}

  static async open(
    name: string,
    prog: ProgramSource,
    limits: SessionLimits,
    opts: { provider: SandboxProvider; label: string },
  ): Promise<ProgramSession> {
    const lang = getLanguage(prog.language);
    const memLimitMb = limits.memoryMb + lang.memoryOverheadMb;
    const c = await opts.provider.acquire(lang, {
      memoryMb: lang.compile ? COMPILE_LIMITS.memoryMb : memLimitMb + SUPERVISOR_HEADROOM_MB,
      // Non-numeric label: the janitor only expires it by time, never by judge-task state.
      taskId: opts.label,
      lifetimeS: 1200,
    });
    const s = new ProgramSession(
      name,
      lang,
      c,
      opts.provider,
      { ...limits, memoryMb: memLimitMb },
      limits.memoryMb,
    );
    try {
      s.files = { [lang.sourceFile]: prog.source };
      if (lang.compile) {
        const ce = await compile(c, lang.compile, s.files);
        if (ce.failed) throw new AnalysisError(`${name} does not compile:\n${ce.output}`);
        s.files = undefined;
      }
      await setMemory(c, memLimitMb + SUPERVISOR_HEADROOM_MB);
      return s;
    } catch (e) {
      await s.close();
      throw e;
    }
  }

  private spec(id: string, stdin: string): RunSpec {
    return {
      id,
      cmd: runCommand(this.lang, this.heapMb),
      stdin,
      cpuKillS: cpuKillSeconds(this.limits.cpuMs),
      wallLimitS: wallLimitSeconds(this.limits.cpuMs),
      outputLimitBytes: this.limits.outputBytes,
    };
  }

  /** Runs every input (in order) and returns one result per input. */
  async run(inputs: string[]): Promise<RunResult[]> {
    const out: RunResult[] = [];
    for (let i = 0; i < inputs.length; i += RUNS_PER_EXEC) {
      const part = inputs.slice(i, i + RUNS_PER_EXEC);
      const res = await execBatch(this.c, {
        files: this.files,
        stopOnFailure: false,
        runs: part.map((stdin, k) => this.spec(String(i + k), stdin)),
      });
      this.files = undefined; // written once; the container keeps them
      const byId = new Map(res.map((r) => [r.id, r]));
      part.forEach((_, k) => {
        const r = byId.get(String(i + k));
        if (!r) throw new AnalysisError(`${this.name}: supervisor returned no result`);
        out.push(r);
      });
    }
    return out;
  }

  async close(): Promise<void> {
    await this.provider.release(this.c).catch(() => undefined);
  }
}

/** Opens several sessions; if any fails, the ones already open are closed. */
export async function openAll(
  specs: Array<Parameters<typeof ProgramSession.open>>,
): Promise<ProgramSession[]> {
  const settled = await Promise.allSettled(specs.map((a) => ProgramSession.open(...a)));
  const ok = settled.flatMap((s) => (s.status === 'fulfilled' ? [s.value] : []));
  const failed = settled.find((s) => s.status === 'rejected');
  if (failed) {
    await Promise.all(ok.map((s) => s.close()));
    throw failed.reason;
  }
  return ok;
}

/** Turns a generator case into its stdin line. */
export const genInput = (n: number, maxv: number, seed: number) => `${n} ${maxv} ${seed}\n`;
