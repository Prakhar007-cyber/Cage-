// Unit: the docker run builder emits every hardening flag, and each ablation weakens exactly one.
import { describe, expect, it } from 'vitest';
import {
  ABLATIONS,
  buildRunArgs,
  buildUpdateArgs,
  HARDENED,
  SAFETY_CEILINGS,
  type AblationName,
} from '../../src/sandbox/hardening';

const spec = {
  image: 'cage-python:1',
  name: 'cage-test',
  uid: 23456,
  memoryMb: 288,
  labels: { cage: '1', 'cage.task': '7' },
  seccompPath: '/x/seccomp/cage.json',
  command: ['python3', '/cage/supervisor.py', 'idle'],
};

const pair = (args: string[], flag: string) => args[args.indexOf(flag) + 1];

describe('buildRunArgs (hardened)', () => {
  const args = buildRunArgs(HARDENED, spec);
  it('isolates network, filesystem and privileges', () => {
    expect(pair(args, '--network')).toBe('none');
    expect(args).toContain('--read-only');
    expect(pair(args, '--cap-drop')).toBe('ALL');
    expect(args).toContain('no-new-privileges');
    expect(args).toContain('seccomp=/x/seccomp/cage.json');
    expect(pair(args, '--user')).toBe('23456:23456');
    expect(args).not.toContain('--privileged');
    expect(args.join(' ')).not.toMatch(/docker\.sock|-v |--volume/);
  });
  it('limits resources with no swap', () => {
    expect(pair(args, '--pids-limit')).toBe('64');
    expect(pair(args, '--memory')).toBe('288m');
    expect(pair(args, '--memory-swap')).toBe('288m');
    expect(pair(args, '--cpus')).toBe('1');
    expect(pair(args, '--tmpfs')).toBe(
      '/work:rw,exec,nosuid,nodev,size=64m,uid=23456,gid=23456,mode=0700',
    );
    const ulimits = args.filter((_, i) => args[i - 1] === '--ulimit');
    expect(ulimits).toEqual([`fsize=${16 * 1024 * 1024}`, 'nofile=64', 'core=0', 'nproc=256']);
  });
  it('labels containers for the janitor and puts the image last', () => {
    expect(args).toContain('cage=1');
    expect(args).toContain('cage.task=7');
    expect(args.slice(-4)).toEqual(['cage-python:1', 'python3', '/cage/supervisor.py', 'idle']);
  });
  it('builds update args that keep swap disabled', () => {
    expect(buildUpdateArgs(HARDENED, 'abc', 100)).toEqual([
      'update',
      '--memory',
      '100m',
      '--memory-swap',
      '100m',
      'abc',
    ]);
  });
});

describe('ablations', () => {
  const base = buildRunArgs(HARDENED, spec);
  it.each(Object.keys(ABLATIONS) as AblationName[])('%s changes the args', (name) => {
    expect(buildRunArgs(ABLATIONS[name](HARDENED), spec)).not.toEqual(base);
  });
  it('replaces limits with finite safety ceilings, never removes them', () => {
    const pids = buildRunArgs(ABLATIONS['pids-limit'](HARDENED), spec);
    expect(pair(pids, '--pids-limit')).toBe(String(SAFETY_CEILINGS.pidsLimit));
    const mem = buildRunArgs(ABLATIONS['memory-limit'](HARDENED), spec);
    expect(pair(mem, '--memory')).toBe('1024m');
    const swap = buildRunArgs(ABLATIONS['no-swap'](HARDENED), spec);
    expect(pair(swap, '--memory-swap')).toBe(`${288 + SAFETY_CEILINGS.swapMb}m`);
  });
  it('network ablation uses the internal-only network, never the default bridge', () => {
    const net = buildRunArgs(ABLATIONS['network-none'](HARDENED), spec);
    expect(pair(net, '--network')).toBe('cage-ablate-net');
  });
  it('root ablation still drops capabilities and keeps seccomp', () => {
    const root = buildRunArgs(ABLATIONS['non-root'](HARDENED), spec);
    expect(pair(root, '--user')).toBe('0:0');
    expect(pair(root, '--cap-drop')).toBe('ALL');
    expect(root).toContain('seccomp=/x/seccomp/cage.json');
  });
});
