/**
 * pool.ts — Feature C: a warm pool of SINGLE-USE containers.
 *
 * Idle containers are pre-started with every hardening flag, running only the idle supervisor.
 * acquire() hands one out; release() DESTROYS it (never returns it to the pool) and a fresh one
 * is started in the background. So we get warm-start latency without ever letting state
 * (files in /work, background processes, cache contents) leak from one submission to the next.
 *
 * Pool size adapts to queue depth: target = clamp(min + queued, min, max) per language.
 */
import { getLanguage, LANGUAGES, type Language } from '../languages';
import { HARDENED } from './hardening';
import {
  destroyContainer,
  startContainer,
  type Container,
  type SandboxProvider,
  type StartOptions,
} from './sandbox';

/** Warm containers start with enough memory for compilation; judge() shrinks it per problem. */
const POOL_START_MB = 768;
const POOL_LIFETIME_S = 1800;
/** Retire idle containers well before their janitor expiry label. */
const POOL_MAX_AGE_MS = 10 * 60_000;

export class WarmPool implements SandboxProvider {
  private idle = new Map<string, Array<Container & { expiresAt: number }>>();
  private starting = new Map<string, number>();
  private target = new Map<string, number>();
  private closed = false;
  stats = { warmHits: 0, coldMisses: 0, started: 0 };

  constructor(
    private readonly min: number,
    private readonly max: number,
    private readonly languages: string[] = Object.keys(LANGUAGES),
  ) {
    for (const l of languages) this.target.set(l, min);
  }

  async warmUp(): Promise<void> {
    await Promise.all(this.languages.map((l) => this.refill(l)));
  }

  /** Adaptive sizing: more queued work → more warm containers, within [min, max]. */
  resize(queueDepth: number): void {
    const perLang = Math.min(
      this.max,
      Math.max(this.min, this.min + Math.ceil(queueDepth / this.languages.length)),
    );
    for (const l of this.languages) {
      this.target.set(l, perLang);
      void this.refill(l);
    }
  }

  async acquire(lang: Language, opts: StartOptions): Promise<Container> {
    const usesDefaultProfile = !opts.hardening || opts.hardening === HARDENED;
    const list = this.idle.get(lang.id) ?? [];
    while (usesDefaultProfile && list.length) {
      const c = list.shift()!;
      void this.refill(lang.id);
      const lifetimeLeftS = (c.expiresAt - Date.now()) / 1000;
      if (lifetimeLeftS > (opts.lifetimeS ?? 300) && Date.now() - c.createdAt < POOL_MAX_AGE_MS) {
        this.stats.warmHits++;
        return c;
      }
      void destroyContainer(c).catch(() => undefined);
    }
    this.stats.coldMisses++;
    return startContainer(lang, opts);
  }

  async release(c: Container): Promise<void> {
    await destroyContainer(c); // single use: destroyed, never recycled
  }

  private async refill(langId: string): Promise<void> {
    if (this.closed) return;
    const list = this.idle.get(langId) ?? [];
    this.idle.set(langId, list);
    const inFlight = this.starting.get(langId) ?? 0;
    const need = (this.target.get(langId) ?? this.min) - list.length - inFlight;
    if (need <= 0) return;
    this.starting.set(langId, inFlight + need);
    await Promise.all(
      Array.from({ length: need }, async () => {
        try {
          const c = await startContainer(getLanguage(langId), {
            memoryMb: POOL_START_MB,
            role: 'pool',
            lifetimeS: POOL_LIFETIME_S,
          });
          c.warm = true;
          this.stats.started++;
          if (this.closed) await destroyContainer(c);
          else list.push({ ...c, expiresAt: Date.now() + POOL_LIFETIME_S * 1000 });
        } catch {
          // Docker hiccup: the next acquire() simply falls back to a cold start.
        } finally {
          this.starting.set(langId, (this.starting.get(langId) ?? 1) - 1);
        }
      }),
    );
  }

  /** Graceful shutdown: destroy every idle container. */
  async drain(): Promise<void> {
    this.closed = true;
    const all = [...this.idle.values()].flat();
    this.idle.clear();
    await Promise.all(all.map((c) => destroyContainer(c).catch(() => undefined)));
  }

  size(): Record<string, number> {
    return Object.fromEntries(this.languages.map((l) => [l, this.idle.get(l)?.length ?? 0]));
  }
}
