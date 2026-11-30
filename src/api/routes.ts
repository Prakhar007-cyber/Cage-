/**
 * routes.ts — every REST endpoint. Handlers are thin: validate with Zod, call a service, shape
 * the response. Express 5 forwards thrown/async errors to errorHandler automatically.
 */
import { Router } from 'express';
import { z } from 'zod';
import { config } from '../config';
import { pool } from '../db';
import { LANGUAGES } from '../languages';
import { docker } from '../sandbox/docker';
import * as analyses from '../services/analyses';
import * as contests from '../services/contests';
import { collectMetrics } from '../services/metrics';
import * as problems from '../services/problems';
import * as submissions from '../services/submissions';
import { AppError, idParam, parse, rateLimiter, userId } from './http';
import type { LeaderboardHub } from './leaderboard';

const notFound = (what: string) => new AppError(404, 'not_found', `${what} not found`);

export function routes(hub: LeaderboardHub): Router {
  const r = Router();

  r.get('/health', async (_req, res) => {
    const db = await pool.query('SELECT 1').then(
      () => true,
      () => false,
    );
    const d = await docker(['version', '--format', '{{.Server.Version}}'], { timeoutMs: 5000 });
    const ok = db && d.code === 0;
    res
      .status(ok ? 200 : 503)
      .json({ ok, db, docker: d.code === 0 ? d.stdout.trim() : null, platform: config.platform });
  });

  r.get('/metrics', async (_req, res) => {
    res.json(await collectMetrics());
  });

  r.get('/languages', (_req, res) => {
    res.json(
      Object.values(LANGUAGES).map((l) => ({
        id: l.id,
        name: l.name,
        sourceFile: l.sourceFile,
        compiled: l.compile !== null,
        timeMultiplier: l.timeMultiplier,
        memoryOverheadMb: l.memoryOverheadMb,
      })),
    );
  });

  // ---- problems ----
  r.post('/problems', async (req, res) => {
    res.status(201).json(await problems.createProblem(parse(problems.problemInput, req.body)));
  });
  r.get('/problems', async (_req, res) => {
    res.json(await problems.listProblems());
  });
  r.get('/problems/:id', async (req, res) => {
    const p = await problems.getProblem(parse(idParam, req.params.id));
    if (!p) throw notFound('problem');
    res.json(p);
  });
  r.get('/problems/:id/editorial', async (req, res) => {
    const e = await problems.getEditorial(parse(idParam, req.params.id));
    if (!e) throw notFound('editorial');
    if (e === 'contest') {
      throw new AppError(
        403,
        'contest_running',
        'editorials are hidden while the problem is in a running contest',
      );
    }
    res.json(e);
  });
  r.put('/problems/:id', async (req, res) => {
    const p = await problems.updateProblem(
      parse(idParam, req.params.id),
      parse(problems.problemInput, req.body),
    );
    if (!p) throw notFound('problem');
    res.json(p);
  });
  r.delete('/problems/:id', async (req, res) => {
    if (!(await problems.deleteProblem(parse(idParam, req.params.id)))) {
      throw new AppError(409, 'conflict', 'problem not found or it already has submissions');
    }
    res.status(204).end();
  });

  // ---- submissions ----
  r.post('/submissions', rateLimiter(config.rateLimitPerMin), async (req, res) => {
    const input = parse(submissions.submitInput, req.body);
    const key = req.header('idempotency-key') ?? undefined;
    const { id, created } = await submissions.createSubmission(userId(req), input, key);
    res.status(created ? 201 : 200).json({ id, created, status: created ? 'queued' : 'existing' });
  });
  r.get('/submissions/:id', async (req, res) => {
    const s = await submissions.getSubmission(parse(idParam, req.params.id));
    if (!s) throw notFound('submission');
    res.json(s);
  });
  r.get('/submissions', async (req, res) => {
    const q = parse(
      z.object({
        userId: z.string().max(64).optional(),
        problemId: z.coerce.number().int().positive().optional(),
        contestId: z.coerce.number().int().positive().optional(),
        limit: z.coerce.number().int().min(1).max(200).default(50),
      }),
      req.query,
    );
    res.json(await submissions.listSubmissions(q));
  });

  // ---- analyses (complexity analyser, counterexample finder) ----
  r.post('/submissions/:id/analyses', rateLimiter(config.rateLimitPerMin), async (req, res) => {
    const id = parse(idParam, req.params.id);
    const { kind } = parse(z.object({ kind: z.enum(['complexity', 'counterexample']) }), req.body);
    const a = await analyses.requestAnalysis(id, kind);
    res.status(a.created ? 202 : 200).json(a);
  });
  r.get('/submissions/:id/analyses', async (req, res) => {
    res.json(await analyses.listAnalyses(parse(idParam, req.params.id)));
  });
  r.get('/analyses/:id', async (req, res) => {
    const a = await analyses.getAnalysis(parse(idParam, req.params.id));
    if (!a) throw notFound('analysis');
    res.json(a);
  });

  // ---- contests ----
  r.post('/contests', async (req, res) => {
    res.status(201).json(await contests.createContest(parse(contests.contestInput, req.body)));
  });
  r.get('/contests', async (_req, res) => {
    res.json(await contests.listContests());
  });
  r.get('/contests/:id', async (req, res) => {
    const c = await contests.getContest(parse(idParam, req.params.id));
    if (!c) throw notFound('contest');
    res.json(c);
  });
  r.put('/contests/:id', async (req, res) => {
    const c = await contests.updateContest(
      parse(idParam, req.params.id),
      parse(contests.contestInput, req.body),
    );
    if (!c) throw notFound('contest');
    res.json(c);
  });
  r.delete('/contests/:id', async (req, res) => {
    if (!(await contests.deleteContest(parse(idParam, req.params.id)))) {
      throw new AppError(409, 'conflict', 'contest not found or it already has submissions');
    }
    res.status(204).end();
  });
  r.get('/contests/:id/leaderboard', async (req, res) => {
    const b = await contests.leaderboard(parse(idParam, req.params.id));
    if (!b) throw notFound('contest');
    res.json(b);
  });
  r.get('/contests/:id/leaderboard/stream', async (req, res) => {
    const id = parse(idParam, req.params.id);
    if (!(await contests.getContest(id))) throw notFound('contest');
    await hub.subscribe(id, res);
  });

  return r;
}
