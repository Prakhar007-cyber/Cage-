# Cage

A sandboxed code-execution and judging engine (C++17, Python 3, JavaScript) whose **security and
fairness claims are provable and measurable**: it ships with a 41-program attack suite, an ablation
matrix that shows which attack each hardening flag stops, a measured verdict flip rate, and a
plain-English verdict explainer.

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
| Tests | 54 unit + 31 integration tests (real Postgres + Docker) |

## Web dashboard

`npm run dev`, then open **http://localhost:4100/** (it redirects to `/dashboard/`). It uses only the public
API plus three small read-only helpers in `src/api/dashboard.ts`, and has five tabs:

- **Live system**: shows health and queue depth, in-flight work, dead-letters, p50/p99 queue wait and judge time, reaper requeues,
  fenced (rejected) zombie writes, janitor kills, warm-pool hits, the verdict mix, and a recent-submissions
  feed. Click a row to see the plain-English explanation.
- **Run code**: an editor with presets for every verdict in three languages. It submits with an Idempotency-Key and shows
  per-test CPU and memory against the limits. "Retry same key" demonstrates idempotency (HTTP 200, same id), and
  "Burst ×8" fills the queue.
- **Attack lab**: all 41 attacks. Each "Run" executes one inside the hardened sandbox exactly like
  `cage attack` (one at a time), then checks host health. "Run all" produces a live scorecard.
- **Proof**: the pipeline, plus the measured-results table and ablation matrix. Both are read from `README.md` and
  `docs/ablation-results.md` at request time, so the page always matches the docs.
- **Leaderboard**: the ICPC board, pushed over SSE as verdicts commit.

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
npm run images                # builds cage-cpp:1, cage-python:1, cage-node:1
npx cage migrate && npx cage seed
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
npm run test:integration      # real Postgres + Docker
npm run bench                 # -> docs/benchmarks.md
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

Endpoints: `POST/GET /problems`, `GET/PUT/DELETE /problems/:id`, `POST/GET /submissions`,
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

## Docs

[SECURITY.md](docs/SECURITY.md) · [FILES.md](docs/FILES.md) · [ORIGINALITY.md](docs/ORIGINALITY.md) ·
[INTERVIEW.md](docs/INTERVIEW.md) · [RESUME.md](docs/RESUME.md) · [benchmarks.md](docs/benchmarks.md) ·
[ablation-results.md](docs/ablation-results.md)
