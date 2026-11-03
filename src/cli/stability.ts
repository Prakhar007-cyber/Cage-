/**
 * stability.ts — Feature B commands.
 *
 * calibrate: runs the reference CPU-bound and memory-bound programs N times in a hardened
 *            sandbox, computes this machine's speed relative to the reference machine and the
 *            measurement noise, and stores the time-limit multiplier in the `calibration` table.
 * stability: re-judges one stored submission many times, with and without borderline re-runs,
 *            and reports the verdict distribution, CPU-time spread and the verdict flip rate.
 */
import fs from 'node:fs';
import path from 'node:path';
import { config, ROOT_DIR } from '../config';
import { pool } from '../db';
import { judge, type JudgeOutcome } from '../judge/judge';
import {
  computeCalibration,
  isBorderline,
  loadMachineMultiplier,
  median,
  stddev,
} from '../judge/timing';
import { getLanguage } from '../languages';
import { WarmPool } from '../sandbox/pool';
import {
  coldProvider,
  execBatch,
  setMemory,
  startContainer,
  destroyContainer,
} from '../sandbox/sandbox';
import { loadProblemSpec } from '../services/problems';

export async function calibrate(runs: number): Promise<void> {
  const cpp = getLanguage('cpp');
  const c = await startContainer(cpp, { memoryMb: 768, lifetimeS: 1800 });
  try {
    const src = (f: string) => fs.readFileSync(path.join(ROOT_DIR, 'reference', f), 'utf8');
    const build = await execBatch(c, {
      files: { 'cpu.cpp': src('cpu.cpp'), 'mem.cpp': src('mem.cpp') },
      stopOnFailure: true,
      runs: ['cpu', 'mem'].map((n) => ({
        id: n,
        cmd: ['g++', '-O2', '-o', n, `${n}.cpp`],
        stdin: '',
        cpuKillS: 30,
        wallLimitS: 60,
        outputLimitBytes: 65536,
      })),
    });
    if (build.some((b) => b.exitCode !== 0))
      throw new Error(`reference build failed: ${build.map((b) => b.stderr).join('\n')}`);
    await setMemory(c, 256);
    const measure = async (bin: string) => {
      const res = await execBatch(c, {
        stopOnFailure: true,
        runs: Array.from({ length: runs }, (_, i) => ({
          id: `${bin}${i}`,
          cmd: [`./${bin}`],
          stdin: '',
          cpuKillS: 20,
          wallLimitS: 40,
          outputLimitBytes: 4096,
        })),
      });
      return res.map((r) => r.cpuMs);
    };
    const cpu = await measure('cpu');
    const mem = await measure('mem');
    const cal = computeCalibration(cpu, mem);
    await pool.query(
      `INSERT INTO calibration (host, multiplier, noise_cv, raw) VALUES ($1,$2,$3,$4)
       ON CONFLICT (host) DO UPDATE SET multiplier = $2, noise_cv = $3, raw = $4, measured_at = now()`,
      [config.host, cal.multiplier, cal.noiseCv, { cpu, mem, ...cal }],
    );
    console.log(`host ${config.host} (${config.platform}), ${runs} runs each`);
    console.log(
      `cpu probe ms: ${cpu.join(', ')}  median ${median(cpu)}  stddev ${stddev(cpu).toFixed(1)}`,
    );
    console.log(
      `mem probe ms: ${mem.join(', ')}  median ${median(mem)}  stddev ${stddev(mem).toFixed(1)}`,
    );
    console.log(
      `speed ratios vs reference: cpu ${cal.cpuRatio.toFixed(3)}, mem ${cal.memRatio.toFixed(3)}`,
    );
    console.log(
      `=> time-limit multiplier ${cal.multiplier} (noise CV ${(cal.noiseCv * 100).toFixed(2)} %) stored`,
    );
  } finally {
    await destroyContainer(c);
  }
}

interface ModeStats {
  mode: 'on' | 'off';
  verdicts: Record<string, number>;
  flipRate: number;
  nearLimitRuns: number;
  timeMs: { mean: number; stddev: number; min: number; max: number };
  totalReruns: number;
}

function summarize(mode: 'on' | 'off', outs: JudgeOutcome[]): ModeStats {
  const verdicts: Record<string, number> = {};
  for (const o of outs) verdicts[o.verdict] = (verdicts[o.verdict] ?? 0) + 1;
  const majority = Math.max(...Object.values(verdicts));
  const times = outs.map((o) => o.timeMs);
  const raw = outs.map((o) => o.results.map((r) => r.detail.cpuSamples?.[0] ?? r.cpuMs));
  return {
    mode,
    verdicts,
    flipRate: 1 - majority / outs.length,
    nearLimitRuns: raw.filter((ts, i) => ts.some((t) => isBorderline(t, outs[i]!.meta.cpuLimitMs)))
      .length,
    timeMs: {
      mean: Math.round(times.reduce((a, b) => a + b, 0) / times.length),
      stddev: Math.round(stddev(times)),
      min: Math.min(...times),
      max: Math.max(...times),
    },
    totalReruns: outs.reduce((s, o) => s + o.meta.borderlineReruns, 0),
  };
}

export async function stability(
  submissionId: number,
  runs: number,
  mode: 'both' | 'on' | 'off',
  parallel = 1,
) {
  const s = await pool.query<{ problem_id: number; language: string; source: string }>(
    'SELECT problem_id, language, source FROM submissions WHERE id = $1',
    [submissionId],
  );
  const sub = s.rows[0];
  if (!sub) throw new Error('submission not found');
  const problem = (await loadProblemSpec(sub.problem_id))!;
  const multiplier = await loadMachineMultiplier(pool, config.host);
  const warm = new WarmPool(parallel, parallel, [sub.language]);
  await warm.warmUp();
  const modes: Array<'on' | 'off'> = mode === 'both' ? ['off', 'on'] : [mode];
  const stats: ModeStats[] = [];
  try {
    for (const m of modes) {
      const outs: JudgeOutcome[] = [];
      let next = 0;
      const started = Date.now();
      await Promise.all(
        Array.from({ length: parallel }, async () => {
          while (next < runs) {
            next++;
            outs.push(
              await judge(sub.language, sub.source, problem, {
                provider: warm.size()[sub.language] ? warm : coldProvider,
                earlyStop: true,
                batchSize: config.batchSize,
                borderlineRerun: m === 'on',
                machineMultiplier: multiplier,
              }),
            );
            if (outs.length % 25 === 0) console.log(`  [borderline ${m}] ${outs.length}/${runs}`);
          }
        }),
      );
      const st = summarize(m, outs);
      stats.push(st);
      console.log(
        `borderline re-run ${m.toUpperCase()}: ${JSON.stringify(st.verdicts)} flip rate ${(st.flipRate * 100).toFixed(1)} % ` +
          `(${Math.round(st.flipRate * runs)}/${runs}), near-limit runs ${st.nearLimitRuns}, CPU ${st.timeMs.mean}±${st.timeMs.stddev} ms ` +
          `[${st.timeMs.min}..${st.timeMs.max}], ${((Date.now() - started) / 1000).toFixed(0)} s`,
      );
    }
  } finally {
    await warm.drain();
  }
  const md = [
    `# Verdict stability: submission ${submissionId} (generated by \`cage stability\`)`,
    '',
    `${new Date().toISOString()}, ${config.platform}, ${runs} judgings per mode, ${parallel} in parallel, limit ${problem.timeLimitMs} ms x multiplier ${multiplier}.`,
    '',
    '| Borderline re-run | Verdicts | Flip rate | Runs with a test in 70–130 % band | CPU mean ± sd (min..max) | Extra re-runs |',
    '|---|---|---|---|---|---|',
    ...stats.map(
      (x) =>
        `| ${x.mode} | ${JSON.stringify(x.verdicts)} | ${(x.flipRate * 100).toFixed(1)} % (${Math.round(x.flipRate * runs)}/${runs}) | ${x.nearLimitRuns} | ${x.timeMs.mean} ± ${x.timeMs.stddev} (${x.timeMs.min}..${x.timeMs.max}) ms | ${x.totalReruns} |`,
    ),
    '',
    'Flip rate = share of runs whose verdict differs from the majority verdict.',
    '',
  ].join('\n');
  const out = path.join(ROOT_DIR, 'docs', `stability-${submissionId}.md`);
  fs.writeFileSync(out, md);
  console.log(`written ${path.relative(ROOT_DIR, out)}`);
}
