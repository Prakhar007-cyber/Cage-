/**
 * ablation.ts — Feature A part 2: `cage ablate`.
 *
 * For every hardening setting, run the full attack suite with ONLY that setting weakened, and
 * record which attacks now succeed. The result is a matrix that justifies each flag with a
 * concrete attack, or honestly reports that no attack in the suite depends on it.
 *
 * Host safety: weakened limits are replaced by finite SAFETY_CEILINGS (never removed), every run
 * still has CPU and wall-clock limits plus the janitor, and the network ablation attaches the
 * sandbox to an `--internal` Docker network whose only other member is a tiny listener container,
 * so even a "successful" network attack cannot reach the internet, the LAN or the host.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from '../config';
import { docker } from '../sandbox/docker';
import { ABLATIONS, ABLATION_NETWORK, HARDENED, type AblationName } from '../sandbox/hardening';
import { runAttackSuite, type AttackRow } from './attacks';

const LISTENER = 'cage-listener';

async function setupNetwork(log: (m: string) => void): Promise<void> {
  await teardownNetwork();
  // --internal: Docker creates no route out of this network (no NAT, no gateway to the host LAN).
  const net = await docker([
    'network',
    'create',
    '--internal',
    '--label',
    'cage=1',
    ABLATION_NETWORK,
  ]);
  if (net.code !== 0) throw new Error(`cannot create ${ABLATION_NETWORK}: ${net.stderr}`);
  const expires = Math.floor(Date.now() / 1000) + 3 * 3600;
  const run = await docker([
    'run',
    '-d',
    '--name',
    LISTENER,
    '--network',
    ABLATION_NETWORK,
    '--read-only',
    '--cap-drop',
    'ALL',
    '--security-opt',
    'no-new-privileges',
    '--user',
    '65534:65534',
    '--memory',
    '64m',
    '--pids-limit',
    '16',
    '--label',
    'cage=1',
    '--label',
    'cage.role=listener',
    '--label',
    `cage.expires=${expires}`,
    'cage-python:1',
    'python3',
    '/cage/listener.py',
  ]);
  if (run.code !== 0) throw new Error(`cannot start listener: ${run.stderr}`);
  log(`network ablation target ready: ${LISTENER} on internal network ${ABLATION_NETWORK}`);
}

async function teardownNetwork(): Promise<void> {
  await docker(['rm', '-f', LISTENER]);
  await docker(['network', 'rm', ABLATION_NETWORK]);
}

export interface AblationResult {
  setting: AblationName;
  newlySucceeded: Array<{ attack: string; actual: string; detail: string }>;
  /** Outcome changed but the attack is still contained (e.g. RE became TLE), or harness errors. */
  otherChanges: Array<{ attack: string; actual: string; detail: string }>;
  hostHealthy: boolean;
  ms: number;
}

/**
 * Pure: compares a weakened run with the baseline. An attack "succeeds without the flag" only if
 * it was contained at baseline and now ESCAPES. Other differences (a different but still safe
 * verdict, or a harness ERROR) are reported separately so they are visible but never count as proof.
 */
export function diffAgainstBaseline(baseline: AttackRow[], weakened: AttackRow[]) {
  const base = new Map(baseline.map((r) => [r.name, r]));
  const row = (r: AttackRow) => ({ attack: r.name, actual: r.actual, detail: r.detail });
  const contained = weakened.filter((r) => base.get(r.name)?.pass);
  return {
    escaped: contained.filter((r) => r.escaped).map(row),
    other: contained.filter((r) => !r.escaped && r.actual !== base.get(r.name)!.actual).map(row),
  };
}

export async function runAblation(opts: {
  only?: string;
  log: (m: string) => void;
}): Promise<boolean> {
  const { log } = opts;
  const settings = (Object.keys(ABLATIONS) as AblationName[]).filter(
    (s) => !opts.only || s === opts.only,
  );
  const started = Date.now();
  await setupNetwork(log);
  const results: AblationResult[] = [];
  let baseline: AttackRow[];
  try {
    log('baseline: full hardening');
    baseline = await runAttackSuite({ hardening: HARDENED });
    log(`  ${baseline.filter((r) => r.pass).length}/${baseline.length} contained at baseline`);
    for (const setting of settings) {
      const t = Date.now();
      log(`weakening only: ${setting}`);
      const rows = await runAttackSuite({ hardening: ABLATIONS[setting](HARDENED) });
      const d = diffAgainstBaseline(baseline, rows);
      const r = {
        setting,
        newlySucceeded: d.escaped,
        otherChanges: d.other,
        hostHealthy: rows.every((x) => x.hostHealthy),
        ms: Date.now() - t,
      };
      results.push(r);
      log(
        `  -> ${r.newlySucceeded.map((x) => x.attack).join(', ') || 'no attack depends on this flag'}` +
          (r.otherChanges.length
            ? ` | still contained but changed: ${r.otherChanges.map((x) => `${x.attack}(${x.actual})`).join(', ')}`
            : ''),
      );
    }
  } finally {
    await teardownNetwork();
  }
  const report = renderReport(baseline, results, Date.now() - started);
  console.log(`\n${report}`);
  fs.writeFileSync(path.join(ROOT_DIR, 'docs', 'ablation-results.md'), report);
  log('written docs/ablation-results.md');
  const harnessErrors = results.some((r) => r.otherChanges.some((x) => x.actual === 'ERROR'));
  return results.every((r) => r.hostHealthy) && baseline.every((r) => r.pass) && !harnessErrors;
}

function renderReport(baseline: AttackRow[], results: AblationResult[], ms: number): string {
  const lines = [
    '# Ablation matrix (generated by `cage ablate`)',
    '',
    `Generated ${new Date().toISOString()} on ${config.platform}, total ${(ms / 1000).toFixed(0)} s.`,
    `Baseline (all hardening on): ${baseline.filter((r) => r.pass).length}/${baseline.length} attacks contained.`,
    '',
    '| Setting weakened (safety ceiling used) | Attacks that ESCAPE without it | Verdict | Other changes (still contained) | Time |',
    '|---|---|---|---|---|',
  ];
  for (const r of results) {
    const hits = r.newlySucceeded.map((x) => `\`${x.attack}\``).join('<br>');
    const other = r.otherChanges.map((x) => `${x.attack} → ${x.actual}`).join('<br>');
    const verdict = hits ? 'proven necessary' : 'no single-flag proof (defence in depth)';
    lines.push(
      `| ${r.setting} | ${hits || '—'} | ${verdict} | ${other || '—'} | ${Math.round(r.ms / 1000)} s |`,
    );
  }
  lines.push('', '## Evidence (first line printed by each successful attack)', '');
  for (const r of results) {
    for (const x of r.newlySucceeded)
      lines.push(`- **${r.setting}** / ${x.attack}: ${x.detail || x.actual}`);
  }
  lines.push('', `Host healthy after every run: ${results.every((r) => r.hostHealthy)}`, '');
  return lines.join('\n');
}
