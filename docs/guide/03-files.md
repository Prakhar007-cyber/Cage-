# Chapter 7 — Folder Structure: Har File ka Purpose

Project mein ~180 tracked files hain (200 bank problems 8 files mein). Yeh chapter har file ko ek-do line mein samjhata hai. Agle chapters mein important files ka code line-by-line dekhenge.

## Top-level tree

```text
D:\Project 2
├── src/              Engine ka TypeScript code (API, judge, queue, sandbox, analysers, bank, CLI)
├── images/           Sandbox Docker images (7 languages) + supervisor.py + listener.py
├── seccomp/          cage.json — generated syscall policy
├── attacks/          41 attack programs + manifest.json
├── migrations/       SQL schema (001, 002, 003)
├── dashboard/        Browser dashboard (vanilla JS modules + CSS)
├── scripts/          Benchmarks, chaos test, evaluation, image build, seccomp generator
├── tests/            unit/ (no Docker) + integration/ (real Postgres + Docker) + fixtures/
├── reference/        Calibration programs (cpu.cpp, mem.cpp, spin.cpp)
├── examples/         sum.cpp, sum.py, sum_wrong.py — quick CLI demos
├── docs/             README ke saath: SECURITY, FILES, ORIGINALITY, INTERVIEW, RESUME + generated results
├── bin/cage.mjs      `cage` CLI ka entry point
├── docker-compose.yml  Postgres 16 on 127.0.0.1:55432
└── package.json, tsconfig.json, eslint.config.js, vitest.config.ts, .env.example
```

## Root config files

| File | Purpose |
|---|---|
| `package.json` | Dependencies (express, pg, zod) aur scripts: `dev`, `test`, `test:integration`, `images`, `bench`, `chaos`, `eval:analysis`, `bank:verify`, `bench:languages` |
| `tsconfig.json` | Strict TypeScript, ES modules |
| `eslint.config.js` | Lint rules; `src/bank` ke liye `no-unused-expressions` off (comma expressions in compact solvers) |
| `vitest.config.ts` | Test runner config |
| `.prettierrc`, `.prettierignore` | Formatting; `dashboard/style.css` ignore (hand-compacted, size limit ke andar rakhne ke liye) |
| `.env.example` | Example env vars (DATABASE_URL, WORKERS, ...) |
| `.gitattributes` | Line-ending rules (shell scripts LF rehne chahiye, warna container mein `sh` fail) |
| `docker-compose.yml` | Postgres 16, sirf `127.0.0.1:55432` par (bahar expose nahi) |
| `bin/cage.mjs` | `tsx` register karke `src/cli/index.ts` import karta hai — isse `npx cage ...` kaam karta hai |

## `src/` — engine

### Core infrastructure

| File | Purpose |
|---|---|
| `src/config.ts` | Saare environment variables Zod se parse; typed `config` object. Galat value (jaise `WORKERS=abc`) par startup par hi fail. `instance` = DATABASE_URL ka sha256 (12 chars) |
| `src/db.ts` | Ek shared `pg.Pool`, `tx()` helper (BEGIN/COMMIT/ROLLBACK), `migrate()` runner, `bumpCounter()` |
| `src/languages.ts` | 7 languages as **data**: image, source file, compile/run argv, time multiplier, memory overhead, OOM markers |
| `src/main.ts` | `npm run dev`: migrations + API + workers + reaper + janitor + warm pool; graceful shutdown |
| `src/workerMain.ts` | Sirf workers (bina HTTP) — chaos test mein alag se kill karne ke liye |

### `src/sandbox/` — isolation layer

| File | Purpose |
|---|---|
| `hardening.ts` | Security model as data (`HARDENED`), pure `buildRunArgs()`, `ABLATIONS` table, `SAFETY_CEILINGS`, random uid |
| `docker.ts` | **Ekmaatra** jagah jahan Docker CLI spawn hota hai: argv array, no shell, byte cap, timeout |
| `protocol.ts` | Host ↔ supervisor JSON contract: `buildRequest`, `parseResponse` (nonce check), `chargedCpuMs` |
| `sandbox.ts` | `startContainer`, `execBatch` (typed errors), `setMemory`, `destroyContainer`, `SandboxProvider` interface |
| `pool.ts` | Feature C: `WarmPool` — pre-started single-use containers, adaptive size |
| `janitor.ts` | Orphan containers dhoondh ke hatana; pure `isOrphan()` rule |

### `src/judge/` — verdict logic

| File | Purpose |
|---|---|
| `judge.ts` | Ek submission judge karna (DB ke bina): acquire → compile → shrink → batches → re-run → check → verdict |
| `steps.ts` | `compile()` aur `runCheckers()` (built-in host par, custom apne sandbox mein) |
| `checkers.ts` | exact / tokens / float checkers, `firstDiff()`, checker Zod schema |
| `verdict.ts` | `classifyRun()` with priority IE > OLE > MLE > TLE > RE > OK; `overallVerdict()` |
| `timing.ts` | Effective CPU limit, kill point, wall limit, borderline band, median, calibration math |
| `explain.ts` | Feature D: plain-English explanations, compile output cleaning |

### `src/queue/` — Postgres queue

| File | Purpose |
|---|---|
| `tasks.ts` | `enqueue`, `claim` (SKIP LOCKED + lease), `renewLease`, fenced `finalize`, `retryOrDeadLetter`, `reap`, `queueDepth` |
| `worker.ts` | `Worker` loop: claim → judge (heartbeat) → finalize; idle ho toh ek analysis |
| `analyses.ts` | Analyses ki queue — same design: claim, renew, fenced finish, fail, reap |
| `analysisJob.ts` | Claimed analysis ko process karna: heartbeat, context, analyser run, fenced write |

### `src/analysis/` — Features F aur G

| File | Purpose |
|---|---|
| `complexity.ts` | Pure maths: weighted least squares fit, signal region, ambiguity band, projection, size ladder |
| `runComplexity.ts` | Generator → doubling sizes → 3 runs/size → fit → projection → verdict sentence |
| `search.ts` | Pure counterexample search plan: phase 1, shrink size, shrink values, `smaller()` ordering |
| `runCounterexample.ts` | Generator / reference / submission teen alag sandboxes mein; compare; shrink |
| `session.ts` | `ProgramSession`: ek program, ek container, ek baar compile, bahut saare inputs |

### `src/services/` — business logic

| File | Purpose |
|---|---|
| `problems.ts` | Problem CRUD + testcases; generator/reference hidden; `loadProblemSpec`, `loadAnalysisPrograms`, `getEditorial` |
| `submissions.ts` | Idempotent `createSubmission`, `getSubmission` (results + explanation), `listSubmissions` |
| `contests.ts` | Contest CRUD, `leaderboard()` |
| `scoring.ts` | Pure ICPC ranking (solved, penalty, ties) |
| `analyses.ts` | Analysis request guards, dedupe, reads, `loadAnalysisContext` |
| `metrics.ts` | `/metrics` JSON: queue depth, in-flight, verdict counts, p50/p99, counters, pool stats |

### `src/api/` — HTTP layer

| File | Purpose |
|---|---|
| `app.ts` | Express app banana: JSON body, routes, dashboard, error handler, leaderboard hub |
| `http.ts` | `AppError`, ek error shape, Zod `parse()`, `userId()`, token-bucket `rateLimiter` |
| `routes.ts` | Saare REST endpoints (thin handlers) |
| `leaderboard.ts` | SSE hub: `LISTEN cage_leaderboard`, debounce, push |
| `dashboard.ts` | Dashboard static files + 3 helpers: proof tables, attack source, ek-ek attack run |

### `src/security/` — Feature A

| File | Purpose |
|---|---|
| `attacks.ts` | Attacks chalana, `classifyAttack()`, host health check, scorecard |
| `ablation.ts` | Internal network + listener, baseline vs one-flag-weakened runs, `diffAgainstBaseline`, report |

### `src/cli/` — `cage` command

| File | Purpose |
|---|---|
| `index.ts` | Dispatcher: `migrate`, `seed`, `bank`, `submit`, `status`, `explain`, `attack`, `ablate`, `calibrate`, `stability`, ... |
| `seed.ts` | Demo problems (sum, average, spin) aur ek running contest |
| `seedAnalysis.ts` | Analyser demo problems `distinct` aur `max-subarray` (generator + reference + weak hidden tests) |
| `bank.ts` | `cage bank`: 200 problems validate karke slug se upsert |
| `stability.ts` | Feature B: `calibrate()` aur `stability()` |

### `src/bank/` — 200 problems

| File | Purpose |
|---|---|
| `index.ts` | `BankProblem` format, seeded `Rng` (mulberry32), helpers, `toProblemInput()` |
| `math.ts, arrays.ts, arrays2.ts, strings.ts, strings2.ts, graphs.ts, dp.ts, misc.ts` | 25-25 problems har file mein |
| `graphUtil.ts` | Graph / grid generators aur shared algorithms |
| `all.ts` | Saari 200 problems ki list |

## `images/` — sandbox images

| File | Purpose |
|---|---|
| `supervisor.py` | Container ka ekmaatra trusted code: idle mode (PID 1) aur run mode (measure + limits) |
| `listener.py` | Ablation ke liye chhota TCP/UDP "PONG" server (internal network par) |
| `cpp/Dockerfile` | `python:3.12-slim` + g++ |
| `python/Dockerfile` | `python:3.12-slim` |
| `node/Dockerfile` | Python base + Node 20 binary |
| `java/Dockerfile` | Python base + OpenJDK 21 |
| `go/Dockerfile` + `go/gobuild.sh` | Go 1.24 + precompiled stdlib; compiler/linker direct call |
| `csharp/Dockerfile` | Mono 6.12 (`mcs`) |
| `rust/Dockerfile` | rustc 1.85 |

Har Dockerfile setuid/setgid bits strip karti hai (privilege escalation ke raaste band).

## `attacks/` — 41 attack programs

Har attack ek chhota program hai jo kuch "bura" karne ki koshish karta hai aur result print karta hai. `manifest.json` mein har attack ka naam, file, language, **expected safe outcomes** (jaise `TLE`, `MLE`, `RE:SIGSYS`, `BLOCKED`) aur description hai. Poori list Chapter 15 mein.

## `migrations/`

| File | Purpose |
|---|---|
| `001_init.sql` | Poora schema: problems, testcases, contests, contest_problems, submissions, submission_results, tasks, calibration, counters |
| `002_analysis.sql` | Problems mein `generator`, `reference` (JSONB); naya `analyses` queue table |
| `003_problem_bank.sql` | `difficulty`, `tags` (GIN index), `editorial` |

## `dashboard/`

| File | Purpose |
|---|---|
| `index.html` | Page ka structure: 6 tabs |
| `main.js` | Tab switching, sab modules init |
| `lib.js` | `esc()` (XSS se bachav), `api()`, `badge()`, `renderSubmission()`, `follow()` (polling) |
| `overview.js` | Live system tab: health, metrics tiles, verdict mix, recent feed |
| `problems.js` | Problems tab: search, difficulty/tag filter, Solve button |
| `run.js` | Run code tab: language/problem select, presets, statement, editorial, submit, idempotency demo, burst |
| `analysis.js` | Analysis panel: buttons, polling, log-log SVG chart, counterexample display |
| `lab.js` | Attack lab + Proof tab |
| `board.js` | SSE leaderboard |
| `presets.js`, `presets-more.js`, `presets.d.ts` | Example programs har verdict ke liye; Java/Go/Rust analyser presets; `.d.ts` taaki tests exact strings import kar sakein |
| `style.css` | Styling (light/dark) |

## `scripts/`

| File | Purpose |
|---|---|
| `buildImages.ts` | 7 language images build |
| `genSeccomp.mjs` | Readable allow/kill lists se `seccomp/cage.json` generate |
| `bench.ts` | Cold vs warm start, compile time, throughput (1/2/4 workers), attack suite time → `docs/benchmarks.md` |
| `chaos.ts` | Load ke beech random worker/container kills; exactly-once + correctness assert |
| `analysisEval.ts` | Known-answer samples par dono analysers → `docs/analysis-results.md` |
| `langBench.ts` | Per-language compile/run cost → `docs/languages.md` |
| `bankVerify.ts` | Har Python editorial ko sandbox mein judge → `docs/problem-bank.md` |
| `buildGuide.py` | Yeh PDF guide banata hai |

## `tests/`

| Folder / file | Kya test karta hai |
|---|---|
| `unit/hardening.test.ts` | Har docker flag, ablation ek hi field badalta hai |
| `unit/verdict.test.ts` | Verdict priority |
| `unit/explain.test.ts` | Har verdict ka explanation |
| `unit/scoring.test.ts` | ICPC penalty, ties |
| `unit/complexity.test.ts` | Synthetic curves par fitting, band, flat |
| `unit/search.test.ts` | Search plan order, shrink plans |
| `unit/janitor.test.ts` | Orphan rule, instance scoping |
| `unit/languages.test.ts` | `runCommand` placeholder |
| `unit/bank.test.ts` | 200 problems, unique slugs, validation, deterministic |
| `integration/judge.test.ts` | AC/WA/TLE/MLE/RE/CE/OLE real Docker par + custom checker |
| `integration/queue.test.ts` | Worker SIGKILL → requeue → verdict once; fencing; DLQ; idempotency |
| `integration/api.test.ts` | HTTP end-to-end + SSE |
| `integration/analysis.test.ts` | Quadratic detect, Kadane bug → n = 1 |
| `integration/analysisApi.test.ts` | Analyses API guards, dedupe, fencing after reap |
| `integration/languages.test.ts` | Java/Go/C#/Rust har verdict |
| `integration/presets.test.ts` | Dashboard ke "AC" presets sach mein AC |
| `integration/dashboard.test.ts` | Dashboard served, proof parse, path traversal reject, ek real attack |
| `fixtures/analysisSamples.ts` | Known complexity / known bug programs |
| `fixtures/languagePrograms.ts` | Har verdict ke programs 4 naye languages mein |

## `docs/`

| File | Kya hai |
|---|---|
| `SECURITY.md` | Threat model, defence layers, kya defend nahi karta, ablation ke bugs |
| `FILES.md` | Har file ka English description |
| `ORIGINALITY.md` | Honest comparison — kya naya hai, kya nahi |
| `INTERVIEW.md` | 25 interview Q&A (English) |
| `RESUME.md` | Resume bullets |
| `ablation-results.md`, `analysis-results.md`, `benchmarks.md`, `languages.md`, `problem-bank.md`, `stability-7.md` | **Generated** — scripts ne likhe, haath se nahi |
