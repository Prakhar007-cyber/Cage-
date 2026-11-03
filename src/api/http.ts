/**
 * http.ts — small HTTP helpers shared by all routes: one error type and one error shape,
 * Zod validation, the caller's user id, and a per-user rate limiter.
 *
 * Every error response looks like: { "error": { "code": "...", "message": "...", "details"? } }
 */
import type { NextFunction, Request, Response } from 'express';
import { z } from 'zod';

export class AppError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function parse<T extends z.ZodType>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    throw new AppError(400, 'validation_error', 'request validation failed', r.error.issues);
  }
  return r.data;
}

export const idParam = z.coerce.number().int().positive();

/** No auth in this project (documented): the caller identifies itself with X-User-Id. */
export function userId(req: Request): string {
  const raw = req.header('x-user-id') ?? 'anonymous';
  if (!/^[A-Za-z0-9_.-]{1,64}$/.test(raw)) throw new AppError(400, 'bad_user', 'invalid X-User-Id');
  return raw;
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    res
      .status(err.status)
      .json({ error: { code: err.code, message: err.message, details: err.details } });
    return;
  }
  if (err instanceof SyntaxError) {
    res.status(400).json({ error: { code: 'bad_json', message: 'malformed JSON body' } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: 'internal', message: 'internal server error' } });
}

/**
 * Token bucket per user: `perMinute` tokens, refilled continuously. In memory, so it is
 * per API process; good enough for one node, documented as a limitation.
 */
export function rateLimiter(perMinute: number) {
  const buckets = new Map<string, { tokens: number; at: number }>();
  return (req: Request, _res: Response, next: NextFunction) => {
    const key = userId(req);
    const now = Date.now();
    const b = buckets.get(key) ?? { tokens: perMinute, at: now };
    b.tokens = Math.min(perMinute, b.tokens + ((now - b.at) / 60_000) * perMinute);
    b.at = now;
    if (b.tokens < 1) {
      buckets.set(key, b);
      next(new AppError(429, 'rate_limited', `limit is ${perMinute} submissions per minute`));
      return;
    }
    b.tokens -= 1;
    buckets.set(key, b);
    next();
  };
}
