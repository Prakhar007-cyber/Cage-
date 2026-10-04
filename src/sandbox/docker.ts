/**
 * docker.ts — the ONLY place that starts the Docker CLI.
 *
 * Uses child_process.spawn with an argument array: no shell is involved, so user data can never
 * be interpreted as a command. Output is streamed with a hard byte cap (we never buffer an
 * unbounded amount), and every call has a timeout.
 */
import { spawn } from 'node:child_process';

export interface DockerResult {
  code: number | null;
  stdout: string;
  stderr: string;
  timedOut: boolean;
  truncated: boolean;
  ms: number;
}

export interface DockerOptions {
  input?: string;
  timeoutMs?: number;
  maxBytes?: number;
}

export function docker(args: string[], opts: DockerOptions = {}): Promise<DockerResult> {
  const timeoutMs = opts.timeoutMs ?? 60_000;
  const maxBytes = opts.maxBytes ?? 1024 * 1024;
  const started = performance.now();
  return new Promise((resolve) => {
    const child = spawn('docker', args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
    const out: Buffer[] = [];
    const err: Buffer[] = [];
    let outBytes = 0;
    let errBytes = 0;
    let truncated = false;
    let timedOut = false;

    child.stdout.on('data', (chunk: Buffer) => {
      if (outBytes + chunk.length > maxBytes) {
        truncated = true;
        child.kill('SIGKILL');
        return;
      }
      outBytes += chunk.length;
      out.push(chunk);
    });
    child.stderr.on('data', (chunk: Buffer) => {
      if (errBytes < 64 * 1024) {
        errBytes += chunk.length;
        err.push(chunk);
      }
    });
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill('SIGKILL');
    }, timeoutMs);

    child.on('error', (e) => {
      clearTimeout(timer);
      resolve({ code: -1, stdout: '', stderr: String(e), timedOut, truncated, ms: 0 });
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      resolve({
        code,
        stdout: Buffer.concat(out).toString('utf8'),
        stderr: Buffer.concat(err).toString('utf8'),
        timedOut,
        truncated,
        ms: performance.now() - started,
      });
    });
    child.stdin.on('error', () => undefined); // the process may exit before reading all input
    child.stdin.end(opts.input ?? '');
  });
}

/** Convenience: run a docker command and throw if it fails. */
export async function dockerOk(args: string[], opts: DockerOptions = {}): Promise<string> {
  const r = await docker(args, opts);
  if (r.code !== 0) {
    throw new Error(`docker ${args[0]} failed (${r.code}): ${r.stderr.trim().slice(0, 500)}`);
  }
  return r.stdout.trim();
}
