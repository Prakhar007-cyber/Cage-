# Every file, in plain English

Read in this order if you are new: `src/sandbox/hardening.ts` → `images/supervisor.py` →
`src/sandbox/sandbox.ts` → `src/judge/judge.ts` → `src/queue/tasks.ts` → `src/security/ablation.ts`.

## Infrastructure and data

| File | What it does | Key functions / connections |
|---|---|---|
| `docker-compose.yml` | Starts Postgres 16 on `127.0.0.1:55432`. Postgres is both the database and the queue. | Used by everything through `DATABASE_URL`. |
| `migrations/001_init.sql` | The whole schema: problems, testcases, contests, submissions, per-test results, tasks (queue), calibration, counters. | `submissions.verdict_writes` lets tests prove "exactly once". `tasks.attempts` is the fencing token. |
| `seccomp/cage.json` | Generated seccomp allowlist: ~250 allowed syscalls, default EPERM, 48 dangerous syscalls kill the process with SIGSYS, `clone` filtered so it cannot create namespaces. | Passed by `hardening.ts` as `--security-opt seccomp=...`. |
| `scripts/genSeccomp.mjs` | Regenerates `seccomp/cage.json` from readable lists (allow / kill). | Run manually when changing the policy. |
| `images/supervisor.py` | The only trusted code inside a sandbox. `idle` mode is PID 1 (reaps zombies, ignores SIGTERM). `run` mode reads a JSON request, runs each command with RLIMIT_CPU and a wall limit, streams output with a byte cap, measures with `os.wait4` + cgroup `cpu.stat`, detects OOM kills via `memory.events`, kills leftovers with `kill(-1)`, and prints `CAGE-RESULT:<nonce>:<json>`. Makes itself non-dumpable so the submission cannot ptrace it or write to its stdout through `/proc`. | Talks to `src/sandbox/protocol.ts`. |
| `images/listener.py` | A tiny TCP/UDP "PONG" server used only as the target of the network ablation, on an internal-only Docker network. | Started by `src/security/ablation.ts`. |
| `images/{cpp,python,node}/Dockerfile` | Sandbox images: all based on `python:3.12-slim` (the supervisor needs Python), plus g++ or the Node binary. setuid/setgid bits are stripped. | Built by `scripts/buildImages.ts`. |
| `attacks/*.{cpp,py,js}` + `attacks/manifest.json` | 41 attack programs. Each prints `CAGE_ESCAPED: ...` if it achieved its goal or `BLOCKED: ...` if stopped; the manifest declares the expected safe outcome(s). | Run by `src/security/attacks.ts`. |
| `reference/cpu.cpp`, `mem.cpp` | Fixed-work CPU-bound and memory-bound probes used by `cage calibrate`. | `src/cli/stability.ts`. |
| `reference/spin.cpp` | A busy loop tuned to sit near a 1000 ms limit, the subject of `cage stability`. | |

## `src/` — the engine

| File | What it does | Key functions / connections |
|---|---|---|
| `config.ts` | Parses every environment variable with Zod and exposes a typed `config`. Fails fast on bad values. | Imported almost everywhere. |
| `db.ts` | One `pg` pool, `tx()` (BEGIN/COMMIT/ROLLBACK helper), `migrate()` runner, `bumpCounter()`. | |
| `languages.ts` | Languages as data: image, source file, compile and run argv, time multiplier, memory overhead, runtime OOM markers. Adding a language = one entry + one Dockerfile. | `getLanguage()`, `COMPILE_LIMITS`. |
| `main.ts` | `npm run dev`: migrations, API, workers, reaper, janitor, warm pool in one process; graceful shutdown on SIGINT/SIGTERM. `startBackground()` is reused by `workerMain.ts`. | |
| `workerMain.ts` | A worker process without HTTP. Exists so workers can be killed independently (crash tests, chaos). | |
| `sandbox/hardening.ts` | **The security model as data** (`HARDENED`), the **pure** `buildRunArgs()` that turns it into `docker run` arguments (every flag commented), the `ABLATIONS` table (weaken one field, using `SAFETY_CEILINGS`), random per-container uid. | Unit-tested in `tests/unit/hardening.test.ts`. |
| `sandbox/docker.ts` | The only place that spawns the Docker CLI: `spawn` with an argv array (no shell), byte-capped streaming, timeout. | `docker()`, `dockerOk()`. |
| `sandbox/protocol.ts` | Host ↔ supervisor JSON contract: `buildRequest()`, `parseResponse()` (nonce-checked), `chargedCpuMs()` (wait4 vs cgroup CPU). | |
| `sandbox/sandbox.ts` | `startContainer()`, `execBatch()` (with host wall-clock backstop and typed errors: `InfraError`, `SupervisorLostError`, `HostTimeoutError`), `setMemory()` (`docker update`), `destroyContainer()`, and the `SandboxProvider` interface + `coldProvider`. | Used by judge, pool, attacks, bench. |
| `sandbox/pool.ts` | Feature C: `WarmPool` of pre-started single-use containers; destroyed after one use and replaced in the background; adaptive `resize(queueDepth)`. | Implements `SandboxProvider`. |
| `sandbox/janitor.ts` | Finds `cage=1` containers that are expired, exited, or whose task is no longer running, and force-removes them. | `sweepOrphans()`, `listCageContainers()`. |
| `judge/judge.ts` | Judges one submission without touching the database: acquire container → compile → shrink memory → run tests in batches → borderline re-runs → checkers → verdict. | `judge()`; called by worker, attacks, stability. |
| `judge/steps.ts` | `compile()` and `runCheckers()` (built-in on host, custom in its own sandbox). | |
| `judge/checkers.ts` | exact / tokens / float checkers and `firstDiff()` for WA explanations; Zod schema of checker configs. | |
| `judge/verdict.ts` | `classifyRun()` with documented priority (IE > OLE > MLE > TLE > RE > OK) and `overallVerdict()`. | |
| `judge/timing.ts` | Effective CPU limit (problem × language × machine multiplier), kill point, wall limit, borderline band (70–130 %), median, calibration math. | |
| `judge/explain.ts` | Feature D: pure plain-English explanations per test (signals translated, limit vs measurement, hints, first differing line) and compile-output cleaning. | |
| `queue/tasks.ts` | The Postgres queue: `claim()` (SKIP LOCKED + lease), `renewLease()`, fenced `finalize()` (results + verdict + `pg_notify` in one transaction), `retryOrDeadLetter()`, `reap()`. | |
| `queue/worker.ts` | `Worker` loop: claim → judge with heartbeat → finalize; infra errors are retried; graceful `stop()`. | |
| `services/problems.ts` | Problem CRUD with testcases; `loadProblemSpec()` for the judge. | |
| `services/submissions.ts` | Idempotent `createSubmission()` (unique `(user, key)` + `ON CONFLICT`), contest window check, global queue limit; `getSubmission()` with results and explanation. | |
| `services/contests.ts` | Contest CRUD; `leaderboard()` fetches rows and delegates ranking. | |
| `services/scoring.ts` | Pure ICPC ranking: solved, penalty (minute of AC + 20 per rejected attempt; CE/IE free), tie ranks. | Unit-tested. |
| `services/metrics.ts` | `/metrics` JSON from Postgres (queue depth, in-flight, verdict counts, queue-wait and run-latency p50/p99, counters) + pool stats. | |
| `api/app.ts` | Builds the Express app. | |
| `api/http.ts` | `AppError`, the single error shape, Zod `parse()`, `X-User-Id`, per-user token-bucket rate limiter. | |
| `api/routes.ts` | All REST endpoints. | |
| `api/dashboard.ts` | Serves the web dashboard and its helpers: proof tables parsed from the docs, attack source lookup by manifest name (no path joins), and a one-at-a-time attack runner that reuses `runAttack`. | |
| `api/leaderboard.ts` | SSE hub: LISTENs to `cage_leaderboard` notifications from workers (any process), debounces, pushes recomputed boards. | |
| `security/attacks.ts` | Feature A: runs attacks in sandboxes, `classifyAttack()`, per-attack host-health check, scorecard. | `cage attack`. |
| `security/ablation.ts` | Feature A: internal network + listener setup, baseline + one-flag-weakened runs, `diffAgainstBaseline()`, writes `docs/ablation-results.md`. | `cage ablate`. |
| `cli/index.ts` | The `cage` CLI dispatcher. | `bin/cage.mjs` registers tsx and imports it. |
| `cli/seed.ts` | Demo problems and a running contest. | `cage seed`. |
| `cli/stability.ts` | Feature B: `calibrate()` and `stability()`. | |

## Scripts and tests

| File | What it does |
|---|---|
| `scripts/buildImages.ts` | Builds the three sandbox images. |
| `scripts/bench.ts` | Cold vs warm start, compile time, throughput with 1/2/4 workers, attack-suite time → `docs/benchmarks.md`. |
| `scripts/chaos.ts` | Kills worker processes and containers at random under load; asserts terminal-exactly-once and correct verdicts. |
| `tests/unit/*` | Flag builder, verdict priority, checkers, timing, scoring, explainer, attack classification, CPU charging. |
| `tests/integration/judge.test.ts` | AC/WA/TLE/MLE/RE/CE/OLE for C++, Python, JavaScript + custom checker on real Docker. |
| `tests/integration/queue.test.ts` | Worker process SIGKILLed mid-run → requeued → orphan removed → verdict once; fencing; dead-lettering; idempotency. |
| `tests/integration/api.test.ts` | HTTP end to end including SSE leaderboard updates. |
| `tests/integration/dashboard.test.ts` | Dashboard served, proof parsed from docs, attack-name traversal rejected, one real attack contained. |
| `dashboard/*` | Browser dashboard (vanilla ES modules, no build step): `main.js` tabs, `overview.js` metrics/feed, `run.js` submit + idempotency demo, `lab.js` attack lab + proof, `board.js` SSE leaderboard, `lib.js` shared helpers (all user text escaped). |
