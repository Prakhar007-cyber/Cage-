/**
 * analyses.ts — requesting and reading background analyses of a judged submission.
 *
 * Guards (checked when the analysis is requested, so the user gets a clear error at once):
 * - the submission must be judged and must have compiled;
 * - complexity needs a problem generator; counterexample also needs a reference solution and a
 *   built-in checker;
 * - counterexample is refused while the submission's contest is running: comparing against the
 *   reference on chosen inputs would hand contestants an answer oracle.
 * Requesting the same (submission, kind) twice returns the existing job; a failed one is re-queued.
 */
import { AppError } from '../api/http';
import { pool } from '../db';
import type { AnalysisContext } from '../analysis/runComplexity';
import type { AnalysisKind } from '../queue/analyses';
import type { SandboxProvider } from '../sandbox/sandbox';
import { loadAnalysisPrograms, loadProblemSpec } from './problems';

interface AnalysisRow {
  id: number;
  submission_id: number;
  kind: AnalysisKind;
  state: string;
  attempts: number;
  result: unknown;
  error: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

const toApi = (r: AnalysisRow) => ({
  id: Number(r.id),
  submissionId: Number(r.submission_id),
  kind: r.kind,
  state: r.state,
  attempts: r.attempts,
  result: r.result,
  error: r.error,
  createdAt: r.created_at,
  startedAt: r.started_at,
  finishedAt: r.finished_at,
});

export async function requestAnalysis(submissionId: number, kind: AnalysisKind) {
  const s = await pool.query<{
    status: string;
    verdict: string | null;
    problem_id: number;
    contest_running: boolean;
  }>(
    `SELECT s.status, s.verdict, s.problem_id,
            COALESCE(c.starts_at <= now() AND c.ends_at > now(), false) AS contest_running
       FROM submissions s LEFT JOIN contests c ON c.id = s.contest_id WHERE s.id = $1`,
    [submissionId],
  );
  const sub = s.rows[0];
  if (!sub) throw new AppError(404, 'not_found', 'submission not found');
  if (sub.status !== 'done') {
    throw new AppError(409, 'not_judged', 'the submission must be judged first');
  }
  if (sub.verdict === 'CE')
    throw new AppError(409, 'not_runnable', 'the submission did not compile');
  const progs = await loadAnalysisPrograms(sub.problem_id);
  const spec = await loadProblemSpec(sub.problem_id);
  if (!progs?.generator || !spec) {
    throw new AppError(
      409,
      'no_generator',
      'this problem has no input generator, so it cannot be analysed',
    );
  }
  if (kind === 'counterexample') {
    if (!progs.reference)
      throw new AppError(409, 'no_reference', 'this problem has no reference solution');
    if (spec.checker.mode === 'custom') {
      throw new AppError(409, 'custom_checker', 'counterexample search needs a built-in checker');
    }
    if (sub.contest_running) {
      throw new AppError(
        403,
        'contest_running',
        'counterexample search is disabled while the contest is running (it would reveal reference answers)',
      );
    }
  }
  const r = await pool.query<{ id: number; inserted: boolean }>(
    `INSERT INTO analyses (submission_id, kind) VALUES ($1, $2)
     ON CONFLICT (submission_id, kind) DO UPDATE
        SET state = 'queued', attempts = 0, error = NULL, result = NULL,
            started_at = NULL, finished_at = NULL
      WHERE analyses.state = 'failed'
     RETURNING id, (xmax = 0) AS inserted`,
    [submissionId, kind],
  );
  if (r.rows[0]) return { id: Number(r.rows[0].id), created: true };
  const existing = await pool.query<{ id: number }>(
    'SELECT id FROM analyses WHERE submission_id = $1 AND kind = $2',
    [submissionId, kind],
  );
  return { id: Number(existing.rows[0]!.id), created: false };
}

export async function getAnalysis(id: number) {
  const r = await pool.query<AnalysisRow>('SELECT * FROM analyses WHERE id = $1', [id]);
  return r.rows[0] ? toApi(r.rows[0]) : null;
}

export async function listAnalyses(submissionId: number) {
  const r = await pool.query<AnalysisRow>(
    'SELECT * FROM analyses WHERE submission_id = $1 ORDER BY id',
    [submissionId],
  );
  return r.rows.map(toApi);
}

/** Everything a worker needs to run an analysis of this submission. */
export async function loadAnalysisContext(
  submissionId: number,
  opts: { provider: SandboxProvider; machineMultiplier: number; label: string },
): Promise<AnalysisContext | null> {
  const s = await pool.query<{ problem_id: number; language: string; source: string }>(
    'SELECT problem_id, language, source FROM submissions WHERE id = $1',
    [submissionId],
  );
  const sub = s.rows[0];
  if (!sub) return null;
  const [problem, progs] = await Promise.all([
    loadProblemSpec(sub.problem_id),
    loadAnalysisPrograms(sub.problem_id),
  ]);
  if (!problem || !progs?.generator) return null;
  return {
    submission: { language: sub.language, source: sub.source },
    problem,
    generator: progs.generator,
    reference: progs.reference,
    ...opts,
  };
}
