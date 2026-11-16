/**
 * sandbox.ts — DockerSandbox: start a hardened single-use container, run batches in it via the
 * supervisor, resize its memory, and destroy it.
 *
 * Every container is labelled cage=1 with an expiry timestamp so the janitor can find and remove
 * any container whose owner crashed. Containers are NEVER reused across submissions.
 */
import { config } from '../config';
import type { Language } from '../languages';
import { docker } from './docker';
import {
  buildExecArgs,
  buildRunArgs,
  buildUpdateArgs,
  HARDENED,
  memoryFor,
  randomContainerName,
  randomSandboxUid,
  type Hardening,
} from './hardening';
import {
  buildRequest,
  newNonce,
  parseResponse,
  type BatchRequest,
  type RunResult,
} from './protocol';

export interface Container {
  id: string;
  name: string;
  uid: number;
  language: string;
  hardening: Hardening;
  memoryMb: number;
  warm: boolean;
  createdAt: number;
}

/** Docker or the container failed for reasons that are not the submission's fault: retry. */
export class InfraError extends Error {}
/** The supervisor vanished while the container still runs: the submission killed it. */
export class SupervisorLostError extends Error {}
/** The host-side wall-clock backstop fired (for example the supervisor was SIGSTOPped). */
export class HostTimeoutError extends Error {}

export interface StartOptions {
  memoryMb: number;
  hardening?: Hardening;
  role?: 'sandbox' | 'pool' | 'checker' | 'attack';
  taskId?: number | string;
  lifetimeS?: number;
}

export async function startContainer(lang: Language, opts: StartOptions): Promise<Container> {
  const h = opts.hardening ?? HARDENED;
  const name = randomContainerName();
  const uid = randomSandboxUid();
  const expires = Math.floor(Date.now() / 1000) + (opts.lifetimeS ?? 300);
  const args = buildRunArgs(h, {
    image: lang.image,
    name,
    uid,
    memoryMb: opts.memoryMb,
    seccompPath: config.seccompProfile,
    command: ['python3', '/cage/supervisor.py', 'idle'],
    labels: {
      cage: '1',
      'cage.instance': config.instance,
      'cage.role': opts.role ?? 'sandbox',
      'cage.task': String(opts.taskId ?? 'none'),
      'cage.expires': String(expires),
    },
  });
  const r = await docker(args, { timeoutMs: 60_000 });
  if (r.code !== 0) {
    await docker(['rm', '-f', name]).catch(() => undefined);
    throw new InfraError(`docker run failed: ${r.stderr.trim().slice(0, 400)}`);
  }
  return {
    id: r.stdout.trim(),
    name,
    uid,
    language: lang.id,
    hardening: h,
    memoryMb: memoryFor(h, opts.memoryMb),
    warm: false,
    createdAt: Date.now(),
  };
}

async function isRunning(c: Container): Promise<boolean> {
  const r = await docker(['inspect', '-f', '{{.State.Running}}', c.id], { timeoutMs: 15_000 });
  return r.code === 0 && r.stdout.trim() === 'true';
}

/** Runs one batch through the supervisor. Throws a typed error when no trustworthy result exists. */
export async function execBatch(c: Container, req: BatchRequest): Promise<RunResult[]> {
  const nonce = newNonce();
  const input = buildRequest(nonce, req);
  const wallSum = req.runs.reduce((s, r) => s + r.wallLimitS, 0);
  const outSum = req.runs.reduce(
    (s, r) => s + r.outputLimitBytes + (r.stderrLimitBytes ?? 8192),
    0,
  );
  // Host backstop: the supervisor enforces wall limits itself; this only fires if it cannot.
  const timeoutMs = (wallSum + 10) * 1000;
  const r = await docker(buildExecArgs(c.id), {
    input,
    timeoutMs,
    maxBytes: Math.ceil(outSum * 1.4) + 256 * 1024,
  });
  if (r.timedOut) {
    await docker(['kill', c.id]).catch(() => undefined);
    throw new HostTimeoutError(`supervisor did not answer within ${timeoutMs} ms`);
  }
  const results = parseResponse(r.stdout, nonce);
  if (results) return results;
  if (!(await isRunning(c))) {
    throw new InfraError(
      `container ${c.name} is gone (exec exit ${r.code}): ${r.stderr.trim().slice(0, 300)}`,
    );
  }
  throw new SupervisorLostError(`supervisor exited without a result (exit ${r.code})`);
}

/** Moves the container to a different memory limit (compile needs more than the run). */
export async function setMemory(c: Container, memoryMb: number): Promise<void> {
  const target = memoryFor(c.hardening, memoryMb);
  if (target === c.memoryMb) return;
  const r = await docker(buildUpdateArgs(c.hardening, c.id, memoryMb), { timeoutMs: 30_000 });
  if (r.code !== 0) throw new InfraError(`docker update failed: ${r.stderr.trim().slice(0, 300)}`);
  c.memoryMb = target;
}

export async function destroyContainer(c: Pick<Container, 'id'>): Promise<void> {
  await docker(['rm', '-f', c.id], { timeoutMs: 30_000 });
}

/** Where judge() gets containers from: cold (start on demand) or the warm pool. */
export interface SandboxProvider {
  acquire(lang: Language, opts: StartOptions): Promise<Container>;
  release(c: Container): Promise<void>;
}

export const coldProvider: SandboxProvider = {
  acquire: (lang, opts) => startContainer(lang, opts),
  release: (c) => destroyContainer(c),
};
