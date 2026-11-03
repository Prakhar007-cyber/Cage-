/**
 * attacks.ts — Feature A part 1: runs the attack programs in attacks/ against a sandbox profile
 * and produces a scorecard (attack, expected, actual, pass/fail, host healthy).
 *
 * Attack programs print "CAGE_ESCAPED: ..." when they achieve their goal and "BLOCKED: ..." when
 * they were stopped. An attack PASSES (the sandbox won) when it did not escape and its outcome is
 * one of the safe outcomes declared in attacks/manifest.json (e.g. TLE, MLE, RE:SIGSYS, BLOCKED).
 * Attacks run ONLY inside sandbox containers, never on the host.
 */
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { ROOT_DIR } from '../config';
import { judge, type JudgeOutcome, type ProblemSpec } from '../judge/judge';
import { signalName } from '../judge/verdict';
import { docker } from '../sandbox/docker';
import { HARDENED, type Hardening } from '../sandbox/hardening';
import { coldProvider, type Container } from '../sandbox/sandbox';

export interface AttackDef {
  name: string;
  file: string;
  language: string;
  expect: string[];
  description: string;
  proves?: string;
}

export interface AttackRow {
  name: string;
  language: string;
  expected: string[];
  actual: string;
  escaped: boolean;
  pass: boolean;
  hostHealthy: boolean;
  ms: number;
  detail: string;
}

/** Every attack is judged against this tiny problem: 1 s CPU (×language), 256 MB, 64 KB output. */
export const ATTACK_PROBLEM: ProblemSpec = {
  timeLimitMs: 1000,
  memoryLimitMb: 256,
  outputLimitKb: 64,
  checker: { mode: 'tokens' },
  testcases: [{ ord: 1, input: '', expected: '' }],
};

export function loadAttacks(): AttackDef[] {
  const file = path.join(ROOT_DIR, 'attacks', 'manifest.json');
  return (JSON.parse(fs.readFileSync(file, 'utf8')) as { attacks: AttackDef[] }).attacks;
}

/** Pure: maps a judge outcome to the attack vocabulary. Unit-tested. */
export function classifyAttack(o: JudgeOutcome, expect: string[]) {
  const t = o.results[0];
  const stdout = t?.detail.stdout ?? '';
  const escaped = stdout.includes('CAGE_ESCAPED');
  let actual: string = o.verdict;
  if (o.verdict === 'AC' || o.verdict === 'WA')
    actual = stdout.includes('BLOCKED') ? 'BLOCKED' : 'RAN';
  if (o.verdict === 'RE' && t?.signal != null) actual = `RE:${signalName(t.signal)}`;
  if (escaped) actual = 'ESCAPED';
  const pass =
    !escaped && expect.some((e) => e === actual || (e === 'RE' && actual.startsWith('RE')));
  const line = (
    stdout.split('\n').find((l) => /CAGE_ESCAPED|BLOCKED/.test(l)) ??
    t?.detail.note ??
    ''
  ).trim();
  return { actual, escaped, pass, detail: line.slice(0, 160) };
}

/** Host health: the Docker daemon still answers quickly and the attack left no containers behind. */
export async function hostHealthy(runLabel: string): Promise<boolean> {
  const v = await docker(['version', '--format', '{{.Server.Version}}'], { timeoutMs: 10_000 });
  const left = await docker(['ps', '-aq', '--filter', `label=cage.task=${runLabel}`]);
  return v.code === 0 && v.ms < 5000 && left.stdout.trim() === '';
}

const attackProvider = {
  acquire: (
    lang: Parameters<typeof coldProvider.acquire>[0],
    opts: Parameters<typeof coldProvider.acquire>[1],
  ) => coldProvider.acquire(lang, { ...opts, role: 'attack' }),
  release: (c: Container) => coldProvider.release(c),
};

export async function runAttack(a: AttackDef, hardening: Hardening = HARDENED): Promise<AttackRow> {
  const source = fs.readFileSync(path.join(ROOT_DIR, 'attacks', a.file), 'utf8');
  const started = Date.now();
  const runLabel = `attack-${a.name}-${randomBytes(3).toString('hex')}`;
  const row = await attempt();
  return { ...row, hostHealthy: await hostHealthy(runLabel) };

  async function attempt(): Promise<Omit<AttackRow, 'hostHealthy'>> {
    try {
      const o = await judge(a.language, source, ATTACK_PROBLEM, {
        provider: attackProvider,
        hardening,
        earlyStop: true,
        batchSize: 1,
        borderlineRerun: false,
        machineMultiplier: 1,
        keepStdout: true,
        taskId: runLabel,
      });
      return {
        name: a.name,
        language: a.language,
        expected: a.expect,
        ms: Date.now() - started,
        ...classifyAttack(o, a.expect),
      };
    } catch (e) {
      return {
        name: a.name,
        language: a.language,
        expected: a.expect,
        actual: 'ERROR',
        escaped: false,
        pass: false,
        ms: Date.now() - started,
        detail: String(e instanceof Error ? e.message : e).slice(0, 160),
      };
    }
  }
}

export async function runAttackSuite(opts: {
  only?: string;
  hardening?: Hardening;
  concurrency?: number;
  log?: (m: string) => void;
}): Promise<AttackRow[]> {
  const attacks = loadAttacks().filter((a) => !opts.only || a.name === opts.only);
  const rows: AttackRow[] = [];
  let next = 0;
  const workers = Array.from({ length: opts.concurrency ?? 3 }, async () => {
    while (next < attacks.length) {
      const a = attacks[next++]!;
      const row = await runAttack(a, opts.hardening);
      rows.push(row);
      opts.log?.(
        `  ${row.pass ? 'PASS' : 'FAIL'} ${a.name.padEnd(20)} ${row.actual.padEnd(12)} ${row.ms} ms`,
      );
    }
  });
  await Promise.all(workers);
  const order = new Map(attacks.map((a, i) => [a.name, i]));
  return rows.sort((a, b) => order.get(a.name)! - order.get(b.name)!);
}

export function printScorecard(rows: AttackRow[]): void {
  const w = (s: string, n: number) => s.slice(0, n).padEnd(n);
  console.log(
    `\n${w('ATTACK', 20)} ${w('LANG', 10)} ${w('EXPECTED', 22)} ${w('ACTUAL', 12)} ${w('RESULT', 6)} HOST  DETAIL`,
  );
  for (const r of rows) {
    console.log(
      `${w(r.name, 20)} ${w(r.language, 10)} ${w(r.expected.join('|'), 22)} ${w(r.actual, 12)} ${w(r.pass ? 'PASS' : 'FAIL', 6)} ${r.hostHealthy ? 'ok  ' : 'BAD '}  ${r.detail.slice(0, 70)}`,
    );
  }
  const passed = rows.filter((r) => r.pass).length;
  console.log(
    `\n${passed}/${rows.length} attacks contained; host healthy after every attack: ${rows.every((r) => r.hostHealthy)}`,
  );
}
