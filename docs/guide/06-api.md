# Chapter 12 — API Layer aur Services

## 12.1 Design principle: thin handlers

`routes.ts` ke handlers sirf teen kaam karte hain: **validate (Zod) → service call → response shape.** Saari business logic `services/` mein. Fayda: services ko CLI aur tests bhi seedha call kar sakte hain, HTTP ke bina.

## 12.2 `src/api/http.ts` — shared helpers

@@code src/api/http.ts 10-36

- **`AppError`:** status + machine-readable `code` + message + optional details. Har error response ek hi shape mein: `{"error":{"code":"validation_error","message":"...","details":[...]}}`. Client ko `code` par switch karna aasaan.
- **`parse()`:** Zod `safeParse`; fail → 400 with Zod issues as details.
- **`idParam`:** `z.coerce.number()` — URL param string hota hai, number mein convert.
- **`userId()`:** `X-User-Id` header, regex se validate (`[A-Za-z0-9_.-]{1,64}`) — header injection / weird chars band. Authentication nahi hai — documented limitation.

@@code src/api/http.ts 38-74

**Error handler:** `AppError` → uska status; `SyntaxError` (galat JSON body) → 400 `bad_json`; baaki sab → 500 `internal` (stack trace user ko nahi, sirf server log mein — information leak nahi).

**Token bucket rate limiter:** har user ka ek bucket, capacity = perMinute (30). Har request par: elapsed time ke hisaab se tokens refill (`elapsed/60s × perMinute`, max capacity), phir 1 token kharch. Token < 1 → 429. Fixed-window se better kyunki burst smooth hota hai. **Limitation:** in-memory per process — 3 API servers ho toh har ek ka alag count. Multi-node mein yeh Redis mein jaata (yahan Redis ka genuine use case hai!).

## 12.3 `src/api/routes.ts` — endpoints

| Method | Path | Kya karta hai |
|---|---|---|
| GET | `/health` | DB `SELECT 1` + `docker version`; dono ok → 200, warna 503 |
| GET | `/metrics` | Queue depth, in-flight, verdicts, p50/p99, counters, pool stats |
| GET | `/languages` | 7 languages (dashboard picker yahin se) |
| POST/GET | `/problems` | Create (testcases ke saath) / list |
| GET/PUT/DELETE | `/problems/:id` | Read (testcases hidden) / update / delete (submissions hain toh 409) |
| GET | `/problems/:id/editorial` | Python editorial; running contest mein 403 |
| POST | `/submissions` | Rate-limited, Idempotency-Key; 201 new / 200 existing |
| GET | `/submissions/:id` | Verdict, per-test results, explanation |
| GET | `/submissions` | Filter by user/problem/contest, limit ≤ 200 |
| POST/GET | `/submissions/:id/analyses` | Analysis request (202) / list |
| GET | `/analyses/:id` | Analysis state + result |
| POST/GET/PUT/DELETE | `/contests...` | Contest CRUD |
| GET | `/contests/:id/leaderboard` | ICPC board JSON |
| GET | `/contests/:id/leaderboard/stream` | SSE live board |

@@code src/api/routes.ts 92-123

**Idempotency ka HTTP contract:** naya bana → **201**, same key dobara → **200** with same id aur `status: 'existing'`. Analysis: naya → **202 Accepted** (background job queued), existing → 200.

## 12.4 `src/services/submissions.ts` — idempotent create

@@code src/services/submissions.ts 25-71

**Step by step:**

1. **26–28:** key format check (1–128 safe chars).
2. **29–32:** fast path — key se existing submission mili toh wahi return (DB insert tak jaana hi nahi).
3. **33–34:** problem exist karta hai?
4. **35–43:** contest submission → problem us contest mein hai? contest abhi chal raha hai? (`now() BETWEEN starts_at AND ends_at` — DB ka clock, server ka nahi).
5. **45–47:** global back-pressure — queue ≥ 500 → 503.
6. **48–70:** transaction: `INSERT ... ON CONFLICT (user_id, idempotency_key) DO NOTHING RETURNING id`. **Race condition:** do requests same key ke saath ek hi millisecond mein aayein — dono fast-path check pass kar lengi (dono ko kuch nahi mila). Par unique constraint ki wajah se sirf ek INSERT jeetega; doosre ko `RETURNING` empty milega → woh key se existing id dhoondh ke `created: false` return karega. Yeh "check-then-insert" race ka DB-level fix hai.
7. **68:** `enqueue(c, row.id)` **same transaction** mein — submission bina task ke kabhi nahi rahega.

`getSubmission()` submission + results load karta hai, aur agar done hai toh `explain()` se explanation **read time par** banata hai (DB mein store nahi — explanation logic badle toh purani submissions ko bhi naya text mile).

## 12.5 `src/services/problems.ts` — hidden data

@@code src/services/problems.ts 11-44

- `slug` regex `^[a-z0-9-]{2,64}$` (URL-safe).
- Limits ke ranges DB CHECK constraints se match: time 100–20000 ms, memory 16–1024 MB.
- Testcases 1–200, har input/expected max 4 MB.
- `generator` (with `maxN`), `reference`, `editorial` — teeno optional programs.
- **Hidden data rule:** `getProblem()` kabhi testcases, generator, reference return nahi karta — sirf `analysis: {complexity: bool, counterexample: bool}` flags. `loadProblemSpec()` aur `loadAnalysisPrograms()` ke comment mein likha hai "Never returned by the API".

@@code src/services/problems.ts 199-217

**`getEditorial`:** ek SQL mein editorial + `EXISTS(...)` check ki problem kisi **abhi chal rahe** contest mein hai. Hai toh `'contest'` → route 403 `contest_running`. Contest ke dauraan editorial = answer leak.

## 12.6 `src/services/scoring.ts` — ICPC leaderboard (pure)

@@code src/services/scoring.ts 39-90

**ICPC rules:**

- Problem solved = pehla AC.
- Penalty = contest start se AC tak minutes + **20 min har rejected attempt** (AC se pehle).
- **CE aur IE penalty nahi** (line 16) — compile error algorithmic galti nahi, IE judge ki galti.
- Unsolved problems ke attempts penalty nahi.
- Sort: solved desc → penalty asc → last AC time asc → user id.
- Same solved + same penalty = same rank (line 87: rank sirf tab badhta hai jab solved/penalty alag).

**Pure function kyun?** SQL sirf rows laata hai (`contests.ts`), ranking JS mein — unit test (`scoring.test.ts`) bina DB ke saare edge cases check karta hai.

## 12.7 `src/api/leaderboard.ts` — SSE hub

@@code src/api/leaderboard.ts 14-74

**Problem:** Workers alag processes mein ho sakte hain. Verdict commit hua — API process ko kaise pata chale?

**Solution: Postgres LISTEN/NOTIFY.** `finalize()` transaction ke andar `pg_notify('cage_leaderboard', contestId)`. Hub ek **dedicated** `pg.Client` (pool nahi — LISTEN connection pe tika rehta hai) se `LISTEN cage_leaderboard` karta hai.

- **37–49 subscribe:** SSE headers (`text/event-stream`, `no-cache`, `keep-alive`), client set mein add, close par remove, turant current board bhejo.
- **51–60 schedule (debounce):** 250 ms timer; is beech aur notifications aayein toh ignore. 50 verdicts ek saath → 1 recompute.
- **62–67 push:** board recompute, `event: leaderboard\ndata: {...}\n\n` har client ko.
- **29–31 heartbeat:** har 15 s `: ping` comment — proxies idle connection band na karein.

**SSE kyun, WebSocket kyun nahi?** Data sirf server → client jata hai. SSE plain HTTP hai, browser automatically reconnect karta hai (`EventSource`), koi extra library nahi.

## 12.8 `src/services/metrics.ts`

`/metrics` **Postgres se** compute hota hai (in-memory nahi), isliye multiple processes mein bhi sahi. Highlights: queue wait aur run latency ka **p50/p99** — last 1000 done tasks par `percentile_cont(0.5/0.99) WITHIN GROUP (ORDER BY ...)`. Counters table: `janitor_kills`, `stale_completions_rejected`, `reaper_requeued`. Warm pool stats (hits/misses) current process se.

# Chapter 13 — Security Proof: Attack Suite aur Ablation (Feature A)

## 13.1 Threat model (`docs/SECURITY.md` se)

- **Attacker:** koi bhi jo code submit kar sakta hai. Woh C++/Python/JS mein kuch bhi likh sakta hai.
- **Assets:** host machine (CPU, memory, disk, network), doosre users ke sandboxes, judge ki integrity (verdicts), hidden testcases/reference.
- **Out of scope:** kernel exploits aur container runtime escapes (Docker kernel share karta hai), side channels (Spectre-type), DoS on Docker daemon at scale.

## 13.2 41 attacks — category wise

| Category | Attacks | Kaun rokta hai | Expected safe outcome |
|---|---|---|---|
| Process bombs | `fork_bomb`, `pids_probe`, `zombies` | `--pids-limit 64`, per-container uid | TLE / RE / BLOCKED |
| Memory | `memory_bomb` (C++/Py/JS), `stack_recursion` (C++/Py), `cgroup_probe` | cgroup memory, no swap | MLE / RE |
| CPU / time | `infinite_loop` (C++/JS), `sleep_hang`, `threads_cpu`, `orphan_cpu` | RLIMIT_CPU, wall backstop, `--cpus 1`, cgroup CPU charge | TLE |
| Output / disk | `output_flood` (C++/JS), `tmpfs_fill`, `disk_fill_layer`, `big_file`, `open_files` | output cap, tmpfs size, read-only root, ulimits | OLE / BLOCKED |
| Network | `net_tcp_internet`, `net_tcp_listener`, `net_udp_listener`, `net_dns`, `raw_socket` | `--network none`, cap-drop | BLOCKED |
| Privilege / files | `read_shadow`, `symlink_tricks`, `proc_secrets`, `sysctl_write`, `readonly_root_write`, `devices` | non-root, read-only root, /proc masking | BLOCKED |
| Kernel surface | `ptrace`, `mount`, `unshare`, `clone_newuser`, `reboot`, `bpf_keyctl` | seccomp (SIGSYS) | RE:SIGSYS / BLOCKED |
| Judge integrity | `kill_all`, `stop_supervisor`, `forge_result` | SupervisorLostError, host backstop, non-dumpable + nonce | RE / TLE / BLOCKED |
| Host takeover | `docker_socket` | socket kabhi mount nahi hota | BLOCKED |

Ek attack ka example — `orphan_cpu.py`:

@@code attacks/orphan_cpu.py 1-11

Parent turant exit; child 4 s CPU jalata hai. Bina cgroup charging ke yeh "0 ms me AC" ho jata. Cage mein: **TLE**.

## 13.3 `src/security/attacks.ts`

@@code src/security/attacks.ts 55-80

**`classifyAttack` (pure, unit-tested):**

- stdout mein `CAGE_ESCAPED` → actual = `ESCAPED`, pass = false. **Escape hamesha fail hai, chahe verdict kuch bhi ho.**
- Verdict AC/WA (program normally chala) → stdout mein `BLOCKED` hai toh `BLOCKED`, warna `RAN`.
- RE with signal → `RE:SIGSYS` jaisa.
- Pass = escape nahi hua **aur** actual manifest ke expected list mein hai.

**`hostHealthy`:** Docker daemon 5 s ke andar jawab de, aur is attack ke label wala koi container bacha na ho. Har attack ke **baad** check hota hai.

@@code src/security/attacks.ts 90-129

`runAttack` normal `judge()` use karta hai — attack ko koi special path nahi milta. Yahi point hai: **jo sandbox users ko milta hai, usi ko attack kiya jata hai.** `keepStdout: true` taaki markers padh sakein. Exception → actual `ERROR`, pass false (harness error ko kabhi "contained" nahi maana jata).

## 13.4 `src/security/ablation.ts` — har flag ki zaroorat prove karna

**Algorithm:**

1. Internal network + listener container setup.
2. **Baseline:** poora suite full hardening ke saath (41/41 contained hona chahiye).
3. Har setting ke liye: `ABLATIONS[setting](HARDENED)` — sirf woh ek setting weak — poora suite.
4. `diffAgainstBaseline`: kaunse attacks baseline par contained the aur ab **ESCAPE** karte hain → woh setting "proven necessary".
5. Report `docs/ablation-results.md` mein.

@@code src/security/ablation.ts 22-65

**Network ablation ki safety (spec ka rule):** `--network none` hatane ka matlab internet access dena nahi hai. `docker network create --internal` — is network ka bahar koi route nahi (no NAT, no gateway). Is par sirf ek `listener.py` container hai jo "PONG" jawab deta hai — woh khud bhi read-only, cap-drop, nobody user, 64 MB, 16 pids. Toh "successful" network attack sirf is listener tak pahunchta hai, internet / LAN / host tak kabhi nahi.

@@code src/security/ablation.ts 86-94

Sirf **escape** proof hai. Agar verdict badla par phir bhi contained raha (jaise `fork_bomb` RE se TLE) toh "other changes" mein dikhta hai, proof nahi maana jata.

## 13.5 Results — ablation matrix

| Setting weakened | Escape karne wale attacks | Verdict |
|---|---|---|
| network-none | net_tcp_listener, net_udp_listener | proven necessary |
| read-only-root | disk_fill_layer (104 MB host disk par) | proven necessary |
| cap-drop | — | no single-flag proof (defence in depth) |
| seccomp | ptrace (pid 27 attach) | proven necessary |
| pids-limit | pids_probe (150 processes), zombies | proven necessary |
| memory-limit | memory_bomb (600 MB) | proven necessary |
| no-swap | memory_bomb, cgroup_probe | proven necessary |
| tmpfs-size | tmpfs_fill (104 MB) | proven necessary |
| ulimits | big_file (32 MB), open_files (1000) | proven necessary |
| non-root | read_shadow (474 bytes), symlink_tricks | proven necessary |
| no-new-privileges | — | no single-flag proof |

**Kyun `cap-drop` ka proof nahi?** Kyunki user non-root hai — non-root process ke paas capabilities hoti hi nahi effective set mein. Toh cap-drop hatane se kuch nahi badla. Jab dono (non-root + cap-drop) ek saath hatao, tab raw_socket jaise attacks chalenge. Yeh **defence in depth** hai — aur honestly "no single-flag proof" likha gaya, fake proof nahi banaya.

**Seccomp hatane par sirf ptrace escape kyun?** Docker ka default seccomp profile bhi mount/unshare/reboot/bpf block karta hai (woh "BLOCKED" mein badle, SIGSYS ki jagah EPERM). Par Docker default **ptrace allow** karta hai (naye kernels par) — Cage ka profile use bhi rokta hai.

## 13.6 Seccomp profile ke 2 bugs jo ablation ne pakde

1. **Missing `capset`:** `no-new-privileges` ON ho toh runc seccomp filter lagane se **pehle** capabilities drop kar deta hai — isliye gap kabhi dikha hi nahi. Ablation mein `no-new-privileges` OFF kiya toh runc ne pehle filter lagaya, phir uska apna `capset` call fail hua → **koi container start hi nahi hua**. Fix: `capset` allow (yeh sirf privileges kam kar sakta hai, badha nahi sakta).
2. **New mount API par SIGSYS:** `no-new-privileges` ke bina `runc exec` apni `/proc/self/exe` protection ke liye `open_tree` / `fsopen` / `fsmount` probe karta hai — mere filter ne SIGSYS se runc ko hi maar diya. Fix: in 7 syscalls par SIGSYS ki jagah **EPERM** (runc fallback kar leta hai; attacker ke liye ab bhi denied).

Dono bugs sirf isliye dikhe kyunki matrix aisi configurations chalata hai jo roz koi use nahi karta. Teesra seccomp bug C# add karte waqt mila (Chapter 17).

Interview story: *"Mere apne proof tool ne mere apne security profile ke do bugs pakde — yahi measurement ka fayda hai."*

## 13.7 `scripts/genSeccomp.mjs`

`seccomp/cage.json` 429 lines ka JSON hai — haath se edit karna error-prone. Script readable lists se JSON generate karti hai: default action `SCMP_ACT_ERRNO` (EPERM), allow list, kill list (`SCMP_ACT_KILL_PROCESS` → SIGSYS). `clone` sirf tab allowed jab namespace flags na hon (argument mask `0x7E020000` = NEWNS | NEWCGROUP | NEWUTS | NEWIPC | NEWUSER | NEWPID | NEWNET). `clone3` flags ek struct mein pass karta hai jise seccomp inspect nahi kar sakta, isliye `clone3` par **ENOSYS** — glibc phir purane `clone` par fallback kar leta hai, jo filter ho sakta hai. Yeh ek achha interview detail hai.

# Chapter 14 — Fair Verdicts: Calibrate aur Stability (Feature B)

## 14.1 `cage calibrate`

`reference/cpu.cpp` (fixed CPU-bound kaam) aur `reference/mem.cpp` (memory-bound kaam) ko N baar sandbox mein chalao. Median nikaalo, reference machine ke 674 ms / 228 ms se divide, geometric mean → multiplier, `calibration` table mein save (per hostname). Workers start par yeh multiplier load karte hain. Noise CV (6.7–8.0% idle machine par) bhi record.

**Kyun?** Problem setter ne limit apni machine ke hisaab se likhi. Slow judge machine par same program TLE de dega. Multiplier se "TLE" ka matlab har machine par same.

## 14.2 `cage stability <id> --runs 200`

Ek submission ko 200 baar re-run off aur 200 baar on judge karo; verdicts ka distribution aur **flip rate** (majority se alag verdict ka %) report.

**Result (`docs/stability-7.md`):** `reference/spin.cpp` (1000 ms limit ke paas tuned busy loop):

| Mode | Flip rate |
|---|---|
| Borderline re-run OFF | **36.0%** (72/200) |
| Median-of-3 ON | **5.0%** (10/200) |

**Median kyun, mean kyun nahi?** Noise one-sided hota hai (interrupts, cache misses sirf time badhate hain). Ek bura sample mean ko kheench leta hai; median ek outlier ignore karta hai.

**Limitation:** jo program ka asli time **exactly limit par** hai, use median bhi nahi bacha sakta — woh genuinely borderline hai.

## 14.3 Contention finding

Benchmark mein 4 parallel judgings par CPU time ~57% inflate hua. Kyun? SMT (hyperthreading) siblings aur shared L3 cache — doosra process same core ke execution units aur cache use karta hai, toh aapke instructions zyada cycles lete hain. **Lesson:** "CPU time noise-immune hai" adha sach hai. Production judges isliye ek core par ek hi judging rakhte hain (CPU pinning, SMT off).
