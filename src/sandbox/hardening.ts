/**
 * hardening.ts — the sandbox security model as data, plus a PURE function that turns it into
 * `docker run` arguments.
 *
 * Keeping this pure (no I/O) is deliberate: unit tests assert every flag, and `cage ablate`
 * weakens exactly one field at a time to prove which attack each flag stops.
 */
import { randomBytes, randomInt } from 'node:crypto';

export interface Hardening {
  /** 'none' = no network interfaces except loopback. 'internal' is used ONLY by ablation. */
  network: { mode: 'none' } | { mode: 'internal'; name: string };
  readOnlyRoot: boolean;
  capDropAll: boolean;
  seccomp: 'cage' | 'docker-default';
  pidsLimit: number;
  /** null = use the per-run memory (problem limit). A number = fixed ceiling (ablation only). */
  memoryCeilingMb: number | null;
  /** Swap allowed on top of memory. 0 means --memory-swap == --memory, i.e. no swap. */
  swapMb: number;
  tmpfsMb: number;
  ulimits: { fsizeBytes: number; nofile: number; nproc: number };
  nonRoot: boolean;
  noNewPrivileges: boolean;
}

export const HARDENED: Hardening = {
  network: { mode: 'none' },
  readOnlyRoot: true,
  capDropAll: true,
  seccomp: 'cage',
  pidsLimit: 64,
  memoryCeilingMb: null,
  swapMb: 0,
  tmpfsMb: 64,
  ulimits: { fsizeBytes: 16 * 1024 * 1024, nofile: 64, nproc: 256 },
  nonRoot: true,
  noNewPrivileges: true,
};

/**
 * When `cage ablate` weakens a limit it never removes it: it swaps in a generous but FINITE
 * ceiling so an attack that "succeeds" still cannot hurt the host.
 */
export const SAFETY_CEILINGS = {
  pidsLimit: 1024,
  memoryMb: 1024,
  swapMb: 1024,
  tmpfsMb: 512,
  ulimits: { fsizeBytes: 256 * 1024 * 1024, nofile: 4096, nproc: 4096 },
};

export const ABLATION_NETWORK = 'cage-ablate-net';

export const ABLATIONS = {
  'network-none': (h: Hardening): Hardening => ({
    ...h,
    network: { mode: 'internal', name: ABLATION_NETWORK },
  }),
  'read-only-root': (h: Hardening): Hardening => ({ ...h, readOnlyRoot: false }),
  'cap-drop': (h: Hardening): Hardening => ({ ...h, capDropAll: false }),
  seccomp: (h: Hardening): Hardening => ({ ...h, seccomp: 'docker-default' }),
  'pids-limit': (h: Hardening): Hardening => ({ ...h, pidsLimit: SAFETY_CEILINGS.pidsLimit }),
  'memory-limit': (h: Hardening): Hardening => ({
    ...h,
    memoryCeilingMb: SAFETY_CEILINGS.memoryMb,
  }),
  'no-swap': (h: Hardening): Hardening => ({ ...h, swapMb: SAFETY_CEILINGS.swapMb }),
  'tmpfs-size': (h: Hardening): Hardening => ({ ...h, tmpfsMb: SAFETY_CEILINGS.tmpfsMb }),
  ulimits: (h: Hardening): Hardening => ({ ...h, ulimits: { ...SAFETY_CEILINGS.ulimits } }),
  'non-root': (h: Hardening): Hardening => ({ ...h, nonRoot: false }),
  'no-new-privileges': (h: Hardening): Hardening => ({ ...h, noNewPrivileges: false }),
} as const;

export type AblationName = keyof typeof ABLATIONS;

export interface ContainerSpec {
  image: string;
  name: string;
  uid: number;
  memoryMb: number;
  labels: Record<string, string>;
  seccompPath: string;
  command: string[];
}

/** Random uid per container: RLIMIT_NPROC counts processes per uid kernel-wide, so a shared uid
 *  would let a fork bomb in one sandbox make fork() fail in a neighbouring sandbox. */
export function randomSandboxUid(): number {
  return randomInt(20_000, 60_000);
}

export function randomContainerName(): string {
  return `cage-${randomBytes(6).toString('hex')}`;
}

export function memoryFor(h: Hardening, requestedMb: number): number {
  return h.memoryCeilingMb ?? requestedMb;
}

export function memoryArgs(h: Hardening, requestedMb: number): string[] {
  const mem = memoryFor(h, requestedMb);
  // --memory-swap is memory+swap. Setting it equal to --memory disables swap, so a memory hog is
  // OOM-killed promptly instead of thrashing the disk and slowing every other sandbox.
  return ['--memory', `${mem}m`, '--memory-swap', `${mem + h.swapMb}m`];
}

export function buildRunArgs(h: Hardening, spec: ContainerSpec): string[] {
  const user = h.nonRoot ? spec.uid : 0;
  const args = ['run', '-d', '--name', spec.name, '--hostname', 'sandbox', '--log-driver', 'none'];
  for (const [k, v] of Object.entries(spec.labels)) args.push('--label', `${k}=${v}`);

  // Network: no interfaces at all, so no exfiltration, no downloads, no attacking other hosts.
  args.push('--network', h.network.mode === 'none' ? 'none' : h.network.name);
  // Read-only root: the image cannot be modified and nothing can be written to the host's disk
  // through the container's writable layer. Only the size-capped tmpfs below is writable.
  if (h.readOnlyRoot) args.push('--read-only');
  // /work is RAM-backed and size-capped; `exec` is needed to run compiled binaries from it.
  args.push(
    '--tmpfs',
    `/work:rw,exec,nosuid,nodev,size=${h.tmpfsMb}m,uid=${user},gid=${user},mode=0700`,
  );
  args.push('--shm-size', '16m', '--ipc', 'private');
  // Capabilities: drop every root superpower (raw sockets, chown, kill other users, ...).
  if (h.capDropAll) args.push('--cap-drop', 'ALL');
  // no-new-privileges: setuid binaries and file capabilities can never raise privileges.
  if (h.noNewPrivileges) args.push('--security-opt', 'no-new-privileges');
  // Seccomp: our allowlist is stricter than Docker's default (no ptrace, mount, unshare, bpf...).
  if (h.seccomp === 'cage') args.push('--security-opt', `seccomp=${spec.seccompPath}`);
  // pids-limit is enforced by the cgroup for THIS container only: the real fork-bomb defence.
  args.push('--pids-limit', String(h.pidsLimit));
  args.push(...memoryArgs(h, spec.memoryMb));
  args.push('--cpus', '1');
  // Non-root: even with every other layer gone, the process is an unprivileged uid.
  args.push('--user', `${user}:${user}`);
  // ulimits: fsize caps any single file (SIGXFSZ), nofile caps open descriptors, core=0 avoids
  // dumping memory to disk, nproc is a per-uid backstop behind pids-limit.
  args.push('--ulimit', `fsize=${h.ulimits.fsizeBytes}`);
  args.push('--ulimit', `nofile=${h.ulimits.nofile}`);
  args.push('--ulimit', 'core=0');
  args.push('--ulimit', `nproc=${h.ulimits.nproc}`);
  args.push(spec.image, ...spec.command);
  return args;
}

export function buildUpdateArgs(h: Hardening, containerId: string, memoryMb: number): string[] {
  return ['update', ...memoryArgs(h, memoryMb), containerId];
}

export function buildExecArgs(containerId: string): string[] {
  return ['exec', '-i', containerId, 'python3', '/cage/supervisor.py', 'run'];
}
