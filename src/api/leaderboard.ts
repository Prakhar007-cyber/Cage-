/**
 * leaderboard.ts — live leaderboard over Server-Sent Events.
 *
 * Workers may run in other processes, so they cannot push to our HTTP clients directly. Instead
 * finalize() runs pg_notify('cage_leaderboard', contestId) inside its transaction, and this hub
 * LISTENs on a dedicated connection. On a notification it recomputes that contest's leaderboard
 * (debounced, so a burst of verdicts causes one recompute) and pushes it to every subscriber.
 */
import type { Response } from 'express';
import pg from 'pg';
import { config } from '../config';
import { leaderboard } from '../services/contests';

export class LeaderboardHub {
  private clients = new Map<number, Set<Response>>();
  private timers = new Map<number, NodeJS.Timeout>();
  private listener: pg.Client | null = null;
  private heartbeat: NodeJS.Timeout | null = null;

  async start(): Promise<void> {
    this.listener = new pg.Client({ connectionString: config.databaseUrl });
    await this.listener.connect();
    await this.listener.query('LISTEN cage_leaderboard');
    this.listener.on('notification', (n) => {
      const id = Number(n.payload);
      if (Number.isInteger(id) && this.clients.has(id)) this.schedule(id);
    });
    // SSE comment lines keep proxies from closing idle connections.
    this.heartbeat = setInterval(() => {
      for (const set of this.clients.values()) for (const res of set) res.write(': ping\n\n');
    }, 15_000);
  }

  async subscribe(contestId: number, res: Response): Promise<void> {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    const set = this.clients.get(contestId) ?? new Set<Response>();
    this.clients.set(contestId, set);
    set.add(res);
    res.on('close', () => {
      set.delete(res);
      if (set.size === 0) this.clients.delete(contestId);
    });
    const board = await leaderboard(contestId);
    res.write(`event: leaderboard\ndata: ${JSON.stringify(board)}\n\n`);
  }

  private schedule(contestId: number): void {
    if (this.timers.has(contestId)) return;
    this.timers.set(
      contestId,
      setTimeout(() => {
        this.timers.delete(contestId);
        void this.push(contestId);
      }, 250),
    );
  }

  private async push(contestId: number): Promise<void> {
    const set = this.clients.get(contestId);
    if (!set?.size) return;
    const data = JSON.stringify(await leaderboard(contestId));
    for (const res of set) res.write(`event: leaderboard\ndata: ${data}\n\n`);
  }

  async stop(): Promise<void> {
    if (this.heartbeat) clearInterval(this.heartbeat);
    for (const set of this.clients.values()) for (const res of set) res.end();
    await this.listener?.end();
  }
}
