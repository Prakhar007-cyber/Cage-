# Cage

A sandboxed code-execution and judging engine for **7 languages** (C++17, Python, JavaScript, Java,
Go, C#, Rust) whose **security and
fairness claims are provable and measurable**: it ships with a 41-program attack suite, an ablation
matrix that shows which attack each hardening flag stops, a measured verdict flip rate, and a
plain-English verdict explainer. It also goes **beyond the verdict**: a complexity analyser that
catches accepted-but-quadratic solutions, and a counterexample finder that returns the smallest
input that breaks an accepted-but-wrong one.

> Online judges already exist (Judge0, DMOJ, isolate-based systems...) and are far more complete.
> Cage is a from-scratch learning project. Its contribution is making the sandbox's claims
> *checkable*; see [docs/ORIGINALITY.md](docs/ORIGINALITY.md) for an honest comparison.

## Measured results (one laptop, Docker Desktop on Windows/WSL2; raw data in `docs/`)

| What | Measured |
|---|---|
| Attack suite | **41/41** attacks contained (fork/memory/output bombs, network, /proc, seccomp, privilege, CPU-time cheating); host healthy after each |
| Ablation | **9 of 11** hardening settings proven necessary by an attack that escapes when only that setting is weakened; 2 honestly unproven ([matrix](docs/ablation-results.md)) |
| Verdict stability | near-limit submission, 200 judgings each: flip rate **36.0 % → 5.0 %** with median-of-3 borderline re-run ([details](docs/stability-7.md)) |
| Contention finding | 4 parallel judgings inflated *CPU time* by ~57 %: CPU-time judging is not immune to SMT/cache contention |
| Warm pool | first-result latency p50 **611 ms cold → 395 ms warm** (single-use containers) |
| Throughput | 0.94 / 1.27 / 1.54 submissions/s with 1 / 2 / 4 workers (5-test A+B, Docker Desktop daemon-bound) |
| Chaos | 60 submissions, 7 worker SIGKILLs + 8 container kills: **all terminal, each verdict written exactly once, 0 wrong** |
| Complexity analyser | 12 programs of known complexity: true class inside the reported band **11/12**, **0 wrong**, 1 honestly declined as "too fast to measure" ([details](docs/analysis-results.md)) |
| Counterexample finder | 8 programs: **6/6 bugs found, 0 false alarms** on 2 correct ones; smallest possible input reached 5/6 times, in 3–26 s |
| Languages | 7, each verified for AC/WA/TLE/MLE/RE/CE under full hardening; per-language compile CPU, start-up CPU and memory measured ([table](docs/languages.md)) |
| Problem bank | **200 problems** (114 easy, 71 medium, 15 hard; 40+ topics). Expected outputs from a TypeScript solver; an independently written Python editorial for every problem is **Accepted against them: 200/200** ([report](docs/problem-bank.md)) |
| Tests | 82 unit + 90 integration tests (real Postgres + Docker) |

## Web dashboard

`npm run dev`, then open **http://localhost:4100/** (it redirects to `/dashboard/`). It uses only the public
API plus three small read-only helpers in `src/api/dashboard.ts`, and has five tabs:

- **Live system**: shows health and queue depth, in-flight work, dead-letters, p50/p99 queue wait and judge time, reaper requeues,
  fenced (rejected) zombie writes, janitor kills, warm-pool hits, the verdict mix, and a recent-submissions
  feed. Click a row to see the plain-English explanation.
- **Problems**: the 200-problem bank plus the demo problems. Search, filter by difficulty and tag, then click
  **Solve** to open the statement in Run code, where **Load editorial** fills in a Python solution.
- **Run code**: an editor with presets for every verdict in three languages. It submits with an Idempotency-Key and shows
  per-test CPU and memory against the limits. "Retry same key" demonstrates idempotency (HTTP 200, same id), and
  "Burst ×8" fills the queue.
- **Attack lab**: all 41 attacks. Each "Run" executes one inside the hardened sandbox exactly like
  `cage attack` (one at a time), then checks host health. "Run all" produces a live scorecard.
- **Proof**: the pipeline, plus the measured-results table and ablation matrix. Both are read from `README.md` and
  `docs/ablation-results.md` at request time, so the page always matches the docs.
- **Leaderboard**: the ICPC board, pushed over SSE as verdicts commit.

## Beyond the verdict: complexity analyser and counterexample finder

A verdict only says the program passed **these** hidden tests, and hidden tests are often weaker than
the problem's constraints. For problems that come with an **input generator** and a **reference
solution** (problem-setter artefacts, both hidden), Cage can probe the program itself:

- **Complexity analyser**: runs the submission and the reference on generated inputs of doubling size up to the
  problem's max n, 3 runs per size on the judge's CPU clock. It fits `t = c + b·f(n)` for log n … n³ and reports
  the best class **plus every class within noise** (or "too fast to measure"). It projects CPU time at max n.
  > *Your program grows like O(n²) (time ×4.2 per doubling of n); the reference grows like O(n) – O(n log n).
  > It exceeded the 3.3 s CPU limit at n = 50,000; projected at the maximum n = 200,000: ~115.8 s.*
- **Counterexample finder**: stress-tests the submission against the reference on generated inputs, smallest first, then
  shrinks n and the value range (always valid inputs, because the generator makes them). It shows the
  smallest failing input:
  > *Your program gives a wrong answer on an input of size n = 1 with values within ±1: "1 / -1". Expected "-1", got "0".*

Both run as low-priority jobs on the same fenced Postgres queue design (workers take them only when no
judging is waiting). The submission, reference and generator each run in their own sandbox. Counterexample search is refused during a
running contest, because it would reveal reference answers. Accuracy is measured on programs whose answer is known:
[docs/analysis-results.md](docs/analysis-results.md).

```bash
curl -X POST localhost:4100/submissions/42/analyses -H 'content-type: application/json' -d '{"kind":"complexity"}'
# -> 202 {"id":7,"created":true}
curl localhost:4100/analyses/7            # state, result (points, fits, projection, summary)
npm run eval:analysis                     # accuracy on known-answer samples -> docs/analysis-results.md
npm run bank:verify                       # judge all 200 editorials against the solver outputs -> docs/problem-bank.md
```

## Architecture

```mermaid
flowchart LR
  C[CLI / HTTP client] -->|POST /submissions<br>Idempotency-Key| API[Express API<br>Zod, rate limit]
  API -->|INSERT submission + task<br>one transaction| PG[(Postgres<br>data + queue)]
  W1[Worker loop] -->|claim: FOR UPDATE SKIP LOCKED<br>+ lease, heartbeat| PG
  W1 -->|docker exec -i, JSON on stdin| S[Sandbox container<br>single-use, hardened]
  S --- SV[supervisor.py<br>wait4 + cgroup CPU, caps output]
  W1 -->|fenced finalize + pg_notify| PG
  PG -->|LISTEN cage_leaderboard| API
  API -->|SSE| B[Leaderboard subscribers]
  P[Warm pool<br>pre-started, used once] --> W1
  R[Reaper: expired leases → requeue / DLQ] --> PG
  J[Janitor: orphan cage=1 containers] --> S
```

```
submit → [submissions + tasks] → worker claims (SKIP LOCKED, lease) → fresh container
       → compile (768 MB, 15 s) → docker update memory → batches of 5 tests per docker exec
       → supervisor: RLIMIT_CPU, wall limit, output cap, wait4 + cgroup CPU, OOM events
       → classify (IE>OLE>MLE>TLE>RE>checker) → borderline re-run (70–130 %) → checker
       → fenced finalize (results + verdict + NOTIFY in one tx) → container destroyed
```

## Quickstart

Requirements: Docker (Desktop on Windows/macOS, or Engine on Linux, cgroup v2), Node.js 20+.

```bash
docker compose up -d          # Postgres on 127.0.0.1:55432
npm install
npm run images                # builds the 7 language images (~3.7 GB, first build takes several minutes)
npx cage migrate && npx cage seed
npx cage bank                 # loads the 200-problem bank (idempotent)
npm run dev                   # API + dashboard on http://localhost:4100 + 2 workers + reaper + janitor + warm pool
```

```bash
npx cage submit 1 examples/sum.py        # problem 1 = "sum" from the seed; prints the submission id
npx cage status <id> && npx cage explain <id>
npx cage attack               # scorecard; exits non-zero if any attack is not contained
npx cage ablate               # ~35 min: one-flag-at-a-time matrix -> docs/ablation-results.md
npx cage calibrate            # machine speed + noise -> time-limit multiplier
npx cage stability <id> --runs 200
npx cage explain <id>
npm test                      # unit tests (no Docker needed)
npm run test:integration      # real Postgres + Docker (best with DATABASE_URL pointing at a separate database)
npm run bench                 # -> docs/benchmarks.md
npm run bench:languages       # per-language compile/run cost -> docs/languages.md
npm run chaos                 # random worker/container kills under load
```

## API examples

```bash
# create a problem (testcases are hidden from GET responses)
curl -X POST localhost:4100/problems -H 'content-type: application/json' -d '{
  "slug":"sum","title":"A+B","timeLimitMs":1000,"memoryLimitMb":64,
  "checker":{"mode":"tokens"},
  "testcases":[{"input":"1 2\n","expected":"3\n"},{"input":"5 5\n","expected":"10\n"}]}'

# submit (retrying with the same Idempotency-Key returns the same submission, HTTP 200)
curl -X POST localhost:4100/submissions -H 'content-type: application/json' \
  -H 'X-User-Id: alice' -H 'Idempotency-Key: 7f1c...' \
  -d '{"problemId":1,"language":"python","source":"a,b=map(int,input().split())\nprint(a+b)"}'
# -> 201 {"id":42,"created":true,"status":"queued"}

curl localhost:4100/submissions/42        # verdict, per-test results, plain-English explanation
curl localhost:4100/contests/1/leaderboard
curl -N localhost:4100/contests/1/leaderboard/stream   # SSE: event: leaderboard
curl localhost:4100/metrics               # queue depth, in-flight, verdicts, wait/run p50/p99, janitor kills
```

Errors always look like `{"error":{"code":"validation_error","message":"...","details":[...]}}`.

Endpoints: `POST/GET /problems`, `GET /problems/:id/editorial`, `GET /languages`, `POST/GET /submissions/:id/analyses`, `GET /analyses/:id`, `GET/PUT/DELETE /problems/:id`, `POST/GET /submissions`,
`GET /submissions/:id`, `POST/GET /contests`, `GET/PUT/DELETE /contests/:id`,
`GET /contests/:id/leaderboard`, `GET /contests/:id/leaderboard/stream`, `GET /health`, `GET /metrics`.

## Design decisions and trade-offs

| Decision | Why | Cost |
|---|---|---|
| Docker CLI via `spawn(argv[])` | No shell, so no injection; easy to read and to unit-test the args | ~50–100 ms process overhead per call |
| One fresh container per submission, tests via `docker exec` in batches of 5 | Isolation between submissions; batching spreads exec latency | A test cannot be stopped mid-batch except by early-stop inside the supervisor |
| Postgres as the queue | One dependency; verdict and task state commit atomically | Polling (200 ms) instead of push; fine at this scale |
| `attempts` as fencing token | A zombie worker can never write a second verdict | Needs every write to carry (id, attempts, worker) |
| CPU time (wait4) as the judge, wall as backstop | Noisy neighbours steal wall time, not CPU time | Multi-threaded programs are charged the sum of their threads (`--cpus 1` caps it) |
| cgroup CPU charged when ≫ wait4 | Stops "detached child does the work" cheating | Includes ~ms of supervisor overhead in those cases |
| Memory = limit + language overhead + 32 MB, no swap | Runtime/supervisor baseline should not count against the user | Reported memory is the program's own peak RSS |
| Container memory resized with `docker update` after compile | Compiler needs 768 MB; the program gets exactly its limit | ~80 ms per submission |
| Random uid per container | `RLIMIT_NPROC` is per uid kernel-wide; a shared uid would couple sandboxes | Files in the image must be world-readable |
| Seccomp: allowlist, SIGSYS for the dangerous 41, EPERM for probed ones | Clear explanation ("blocked syscall") without breaking runtimes/runc | Allowlist must be maintained; the ablation found two gaps |
| Janitor scoped by `cage.instance` (hash of the database URL) | Two deployments on one Docker daemon must not reap each other's live containers: a task id only means something in its own database (found when the test suite and a dev server killed each other's sandboxes) | Unlabelled legacy containers are only removed by expiry |
| Go: compiler + linker called directly against a standard library precompiled into the image | `go build` needs a writable cache; a fresh container recompiled `fmt`/`os`/… every time (measured 21 s CPU at 1 CPU; a read-only pre-warmed cache is silently ignored). Now 91 ms | Single-file `main` package, no modules |
| Java heap `-Xmx` = problem limit, +160 MB for the JVM itself | JVM RSS includes memory-mapped JDK files; the same allocation-free loop measured 37–176 MB, which must not become a false MLE | Java effectively judged on heap (OutOfMemoryError → MLE) |
| Custom checker in its own sandbox | Problem-setter code is still code | One extra container per submission |

Decisions taken where the spec was ambiguous (simplest option chosen):
- **Batch testcases** = N testcases per `docker exec` (default 5), with early stop between batches and inside a batch.
- **"No auth"**: callers identify with `X-User-Id`; rate limits are per id and per API process.
- **Verdict on borderline**: median of 3 CPU samples decides; the explanation lists all samples.
- **Reference machine** for `cage calibrate` is the development laptop (multiplier 1.0 ≈ it).
- Ports 55432 (Postgres) and 4100 (API) to avoid clashing with common local services.

## Limitations

- Docker isolation only: kernel and runtime escapes, and side channels, are out of scope (`docs/SECURITY.md`).
- No authentication; in-memory rate limiting per process.
- Testcases live in Postgres; fine for KB–MB tests, not for huge inputs.
- All numbers come from one Windows laptop running Docker Desktop. Native Linux will differ.
- Feature E (code similarity) was not built.
- Language constraints: Java's public class must be `Main`; C# runs on Mono (C# 7, not the .NET SDK, which needs a
  project file and a NuGet restore per build); Go and Rust programs are single files using only the standard library.
- The analysers only see inputs the problem's generator produces; "no counterexample" is evidence, not proof.

## Docs

[SECURITY.md](docs/SECURITY.md) · [FILES.md](docs/FILES.md) · [ORIGINALITY.md](docs/ORIGINALITY.md) ·
[INTERVIEW.md](docs/INTERVIEW.md) · [RESUME.md](docs/RESUME.md) · [benchmarks.md](docs/benchmarks.md) ·
[ablation-results.md](docs/ablation-results.md) · [analysis-results.md](docs/analysis-results.md) · [languages.md](docs/languages.md) · [problem-bank.md](docs/problem-bank.md)
