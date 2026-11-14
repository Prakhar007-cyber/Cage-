/**
 * dashboard.ts — serves the web dashboard (static files in /dashboard) plus three JSON helpers it
 * needs that the REST API does not expose:
 *   GET  /dashboard/api/proof             → measured-results table (README.md), ablation matrix
 *                                            (docs/ablation-results.md) and the attack catalogue
 *   GET  /dashboard/api/attacks/:name     → source code of one attack (for display)
 *   POST /dashboard/api/attacks/:name/run → runs ONE attack exactly like `cage attack` does
 * Numbers shown on the dashboard are read from the generated docs, never typed into the UI, so the
 * page cannot drift from what was measured.
 *
 * Safety: attack programs only ever run through runAttack(), i.e. inside a fully hardened sandbox
 * container, followed by the host-health check. A mutex allows one attack at a time so a visitor
 * clicking every button cannot turn the dashboard into a load generator.
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import { ROOT_DIR } from '../config';
import { loadAttacks, runAttack } from '../security/attacks';
import { AppError } from './http';

/** Returns the first markdown table found after `marker` (or from the top), header row removed. */
function readTable(file: string, marker?: string): string[][] {
  if (!fs.existsSync(file)) return [];
  let lines = fs.readFileSync(file, 'utf8').split('\n');
  if (marker)
    lines = lines.slice(
      Math.max(
        0,
        lines.findIndex((l) => l.startsWith(marker)),
      ),
    );
  const rows: string[][] = [];
  for (const line of lines.slice(lines.findIndex((l) => l.startsWith('|')))) {
    if (!line.startsWith('|')) break;
    const cells = line
      .slice(1, line.trimEnd().length - 1)
      .split('|')
      .map((c) => c.trim());
    if (!cells[0]!.startsWith('---')) rows.push(cells);
  }
  return rows.slice(1);
}

function findAttack(name: string | undefined) {
  // Look the name up in the manifest instead of joining it into a path: no traversal possible.
  const a = loadAttacks().find((x) => x.name === name);
  if (!a) throw new AppError(404, 'not_found', 'attack not found');
  return a;
}

let attackRunning: string | null = null;

export function dashboardRoutes(): Router {
  const r = Router();
  r.get('/', (_req, res) => res.redirect('/dashboard/'));

  r.get('/dashboard/api/proof', (_req, res) => {
    const ablationFile = path.join(ROOT_DIR, 'docs', 'ablation-results.md');
    const generated = fs.existsSync(ablationFile)
      ? (fs
          .readFileSync(ablationFile, 'utf8')
          .split('\n')
          .find((l) => l.startsWith('Generated')) ?? null)
      : null;
    res.json({
      measured: readTable(path.join(ROOT_DIR, 'README.md'), '## Measured results'),
      ablation: { generated, rows: readTable(ablationFile) },
      attacks: loadAttacks().map((a) => ({
        name: a.name,
        language: a.language,
        expect: a.expect,
        description: a.description,
        proves: a.proves ?? null,
      })),
    });
  });

  r.get('/dashboard/api/attacks/:name', (req, res) => {
    const a = findAttack(req.params.name);
    res.json({
      name: a.name,
      source: fs.readFileSync(path.join(ROOT_DIR, 'attacks', a.file), 'utf8'),
    });
  });

  r.post('/dashboard/api/attacks/:name/run', async (req, res) => {
    const a = findAttack(req.params.name);
    if (attackRunning) {
      throw new AppError(409, 'busy', `attack ${attackRunning} is still running; one at a time`);
    }
    attackRunning = a.name;
    try {
      res.json(await runAttack(a));
    } finally {
      attackRunning = null;
    }
  });

  r.use('/dashboard', express.static(path.join(ROOT_DIR, 'dashboard'), { index: 'index.html' }));
  return r;
}
