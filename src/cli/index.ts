/**
 * cli/index.ts — the `cage` command-line tool.
 *
 *   cage migrate | seed | bank         (bank = load the 200-problem bank)
 *   cage submit <problemId> <file> [--lang cpp|python|javascript] [--user u] [--contest id]
 *   cage status <submissionId>         cage explain <submissionId>
 *   cage attack [--only name]          cage ablate [--only setting]
 *   cage calibrate [--runs 7]          cage stability <submissionId> [--runs 200] [--mode both|on|off] [--parallel 1]
 *   cage bench                         cage janitor
 *
 * submit talks to the HTTP API (so it goes through validation, rate limits, idempotency);
 * status/explain read Postgres directly so they work even when the API is down.
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { config, ROOT_DIR } from '../config';
import { migrate, pool } from '../db';
import { sweepOrphans } from '../sandbox/janitor';
import { getSubmission } from '../services/submissions';

const [cmd = 'help', ...rest] = process.argv.slice(2);
const flag = (name: string, def?: string) => {
  const i = rest.indexOf(`--${name}`);
  return i >= 0 ? rest[i + 1] : def;
};
const positional = rest.filter((a, i) => !a.startsWith('--') && !rest[i - 1]?.startsWith('--'));
const api = process.env.CAGE_URL ?? `http://localhost:${config.port}`;
const EXT: Record<string, string> = {
  '.cpp': 'cpp',
  '.cc': 'cpp',
  '.py': 'python',
  '.js': 'javascript',
};

async function main(): Promise<number> {
  switch (cmd) {
    case 'migrate':
      console.log('applied:', (await migrate()).join(', ') || 'nothing (up to date)');
      return 0;
    case 'seed': {
      await migrate();
      const { seed } = await import('./seed');
      await seed();
      return 0;
    }
    case 'bank': {
      await migrate();
      const { loadBank } = await import('./bank');
      await loadBank();
      return 0;
    }
    case 'submit': {
      const [problemId, file] = positional;
      if (!problemId || !file) throw new Error('usage: cage submit <problemId> <file>');
      const language = flag('lang') ?? EXT[path.extname(file)];
      const contest = flag('contest');
      const res = await fetch(`${api}/submissions`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-user-id': flag('user', 'cli')!,
          'idempotency-key': randomUUID(),
        },
        body: JSON.stringify({
          problemId: Number(problemId),
          language,
          source: fs.readFileSync(file, 'utf8'),
          ...(contest ? { contestId: Number(contest) } : {}),
        }),
      });
      console.log(res.status, JSON.stringify(await res.json()));
      return res.ok ? 0 : 1;
    }
    case 'status':
    case 'explain': {
      const s = await getSubmission(Number(positional[0]));
      if (!s) throw new Error('submission not found');
      if (cmd === 'status') {
        console.log(
          `#${s.id} ${s.language} problem ${s.problemId}: ${s.status} ${s.verdict ?? ''} ${s.timeMs ?? '-'} ms ${s.memoryKb ?? '-'} KB`,
        );
        for (const r of s.results)
          console.log(
            `  test ${r.ord}: ${r.verdict} cpu=${r.cpuMs}ms wall=${r.wallMs}ms mem=${r.memoryKb}KB${r.reruns ? ` reruns=${r.reruns}` : ''}`,
          );
      } else if (!s.explanation) {
        console.log(`#${s.id} is ${s.status}; no verdict yet.`);
      } else {
        console.log(`#${s.id}: ${s.explanation.summary}\n`);
        for (const t of s.explanation.tests)
          console.log(
            `test ${t.ord} [${t.verdict}] ${t.text}${t.hint ? `\n    hint: ${t.hint}` : ''}`,
          );
      }
      return 0;
    }
    case 'attack': {
      const { runAttackSuite, printScorecard } = await import('../security/attacks');
      const rows = await runAttackSuite({ only: flag('only'), log: (m) => console.log(m) });
      printScorecard(rows);
      return rows.every((r) => r.pass && r.hostHealthy) ? 0 : 1;
    }
    case 'ablate': {
      const { runAblation } = await import('../security/ablation');
      return (await runAblation({ only: flag('only'), log: (m) => console.log(m) })) ? 0 : 1;
    }
    case 'calibrate': {
      const { calibrate } = await import('./stability');
      await calibrate(Number(flag('runs', '7')));
      return 0;
    }
    case 'stability': {
      const { stability } = await import('./stability');
      await stability(
        Number(positional[0]),
        Number(flag('runs', '200')),
        flag('mode', 'both') as 'both' | 'on' | 'off',
        Number(flag('parallel', '1')),
      );
      return 0;
    }
    case 'bench':
      return (
        spawnSync(
          process.execPath,
          ['--import', 'tsx', path.join(ROOT_DIR, 'scripts', 'bench.ts')],
          { stdio: 'inherit' },
        ).status ?? 1
      );
    case 'janitor':
      console.log(`removed ${await sweepOrphans()} orphan container(s)`);
      return 0;
    default:
      console.log(fs.readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0]);
      return cmd === 'help' ? 0 : 1;
  }
}

main()
  .then(async (code) => {
    await pool.end();
    process.exit(code);
  })
  .catch(async (e) => {
    console.error(e instanceof Error ? e.message : e);
    await pool.end().catch(() => undefined);
    process.exit(1);
  });
