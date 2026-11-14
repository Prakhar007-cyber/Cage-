/**
 * app.ts — builds the Express application: JSON body parsing with a size cap, routes, the
 * consistent error handler, and the SSE leaderboard hub. Kept separate from main.ts so tests
 * can start the API without workers.
 */
import express from 'express';
import { dashboardRoutes } from './dashboard';
import { AppError, errorHandler } from './http';
import { LeaderboardHub } from './leaderboard';
import { routes } from './routes';

export async function createApp() {
  const hub = new LeaderboardHub();
  await hub.start();
  const app = express();
  app.disable('x-powered-by');
  // Problems carry testcases, so the cap is generous; submissions are validated to 64 KB.
  app.use(express.json({ limit: '16mb' }));
  app.use(routes(hub));
  app.use(dashboardRoutes());
  app.use((_req, _res, next) => next(new AppError(404, 'not_found', 'no such route')));
  app.use(errorHandler);
  return Object.assign(app, { hub });
}
