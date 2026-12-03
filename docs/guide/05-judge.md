# Chapter 10 — Judge: judge.ts, steps.ts, verdict.ts, timing.ts, checkers.ts, explain.ts

Sandbox ne "kamra" diya; judge decide karta hai **kya chalana hai, kitni limit, aur verdict kya hai**. Sabse important design: `judge()` **database ko touch nahi karta**. Isliye wahi function worker, `cage attack`, `cage stability`, benchmarks, sab use karte hain.

## 10.1 `src/judge/judge.ts` — data shapes

@@code src/judge/judge.ts 34-92

- **`ProblemSpec`:** judge ko kya chahiye — limits, checker, testcases. DB se `loadProblemSpec()` banata hai.
- **`JudgeOptions`:** provider (cold/warm), hardening (ablation ke liye override), earlyStop, batchSize, borderlineRerun, machineMultiplier, taskId (container label), keepStdout (attack suite ko `CAGE_ESCAPED` padhna hai).
- **`TestResult.detail`:** stderr (last 2000 chars), check result, cpuSamples (re-run ke samples) — explainer inhi se sentences banata hai.
- **`JudgeOutcome.meta`:** cpuLimitMs, multiplier, borderline reruns, warmStart, compileMs — debugging aur explanation ke liye.

## 10.2 `judge()` — setup aur compile

@@code src/judge/judge.ts 94-145

**Line-by-line:**

- **103:** effective CPU limit = problem limit × language multiplier × machine multiplier. Jaise 1000 ms problem, Python (×3), multiplier 1.09 → 3270 ms.
- **104:** memory limit = problem + language overhead (Python +16, JVM +160 MB).
- **105:** container memory = upar + 32 MB supervisor headroom (supervisor ki apni memory user ke against count na ho).
- **121:** compiled language → container 768 MB se start (compiler ke liye).
- **122–132:** container acquire; `lifetimeS` (janitor expiry) = 120 s + compile wall + har test × 3 × wall limit. Worst case bhi cover — taaki janitor zinda container na maare.
- **136:** source file `files` map mein.
- **137–144:** compile; fail → `CE` aur compiler output. Success → `files = undefined` (binary ab container mein hai, dobara bhejne ki zaroorat nahi).
- **145:** `setMemory(c, containerMb)` — memory shrink.

## 10.3 Tests in batches + borderline re-run

@@code src/judge/judge.ts 147-197

- **147–154 `spec()`:** har test ka RunSpec — run command (Java ke liye `-Xmx` fill), stdin, CPU kill point, wall limit, output limit.
- **156–157:** `batchSize` (default 5) tests ek `docker exec` mein. Kyun? Har `docker exec` ~50–100 ms latency. 30 tests alag-alag = 3 s sirf overhead. Batch se amortise.
- **160:** `execBatch` with `stopOnFailure: earlyStop` — supervisor runtime failure par batch ke andar hi ruk jata hai.
- **161–167:** `SupervisorLostError` / `HostTimeoutError` → user ki galti → RE / TLE result, loop break. Baaki errors (InfraError) upar throw → worker retry.
- **174–178:** borderline condition: re-run on hai, CPU limit ke 70–130% mein hai, aur run MLE nahi hai (memory fail ko re-run se fayda nahi).
- **179–183:** 2 aur runs (total 3), samples collect.
- **186:** `r.cpuMs = median(samples)`.
- **187:** agar median limit ke andar hai par first sample ne SIGXCPU paaya tha, signal hata do — warna classify TLE de deta. Yeh chhota par zaroori detail hai.
- **191–197:** checkers chalao (built-in host par, custom sandbox mein). `getChecker/setChecker` closures — checker container pehli zaroorat par banta hai aur poore submission mein reuse (har batch ke liye naya nahi).

## 10.4 Verdict decide karna aur cleanup

@@code src/judge/judge.ts 198-234

- **199–202:** run ka verdict OK hai toh checker decide karega: `ok` → AC, checker crash → IE, warna WA. Run OK nahi (TLE/MLE/...) toh wahi verdict.
- **212–217:** detail fields conditionally add (spread with ternary) — chhota JSON.
- **221–223:** early stop — WA bhi checker ke baad hi pata chalta hai, toh batch ke baaki results bhi drop.
- **225–229:** `finally` — container hamesha release (destroy), chahe exception aaye. Checker container bhi.
- **230–232:** overall verdict = testcase order mein pehla non-AC; time = max CPU; memory = max.

## 10.5 `src/judge/verdict.ts` — priority order

@@code src/judge/verdict.ts 1-62

**Priority kyun yeh hai (comment line 4–11):**

1. **IE** — supervisor program start hi nahi kar paaya. Humari galti, user ki kabhi nahi.
2. **OLE** — output cap cross; **humne** process maara, toh uska exit status (SIGKILL) humara kiya hua hai — use RE nahi bol sakte.
3. **MLE** — cgroup OOM kill, peak RSS > limit, ya runtime ka apna OOM message (`std::bad_alloc`, `MemoryError`, `java.lang.OutOfMemoryError`). OOM killer SIGKILL bhejta hai — agar RE pehle check hota toh MLE ko RE bol dete.
4. **TLE** — wall timeout, CPU > limit, ya SIGXCPU. Yeh bhi signal se "crash" jaisa dikhta hai, isliye RE se pehle.
5. **RE** — koi bhi aur signal ya non-zero exit.
6. **OK** — checker decide karega.

**Rule:** "limit verdicts RE se upar, kyunki limit todne par process hamesha crash hi dikhta hai." Interview mein yeh line yaad rakho.

**Line 52–53 oomMarkers:** sirf tab check jab program crash hua ho — warna koi program jo khud "MemoryError" print kare (bina crash) MLE nahi ban jana chahiye.

## 10.6 `src/judge/timing.ts` — fair time limits

@@code src/judge/timing.ts 13-60

- **13–15:** borderline band 70%–130%, 3 samples.
- **18–19:** reference machine (dev laptop) par `cpu.cpp` 674 ms aur `mem.cpp` 228 ms leta hai.
- **26–28 `cpuKillSeconds`:** kill point = limit × 1.3 + 0.2 s. Kyun limit par hi nahi maarte? Kyunki agar 1050 ms par maar diya toh hume pata hi nahi chalega ki program 1050 tha ya 5000 — borderline re-run ke liye actual number chahiye.
- **30–32 `wallLimitSeconds`:** limit × 2 + 1 s. Sirf backstop.
- **38–43 `median`:** sort karke beech wala; even length par do ka average.
- **52–60 `computeCalibration`:** machine multiplier = **geometric mean** of (measured / reference) CPU-bound aur memory-bound probes ke liye. Geometric mean isliye ki ratios average kar rahe hain. Clamp 0.5–4. Noise = coefficient of variation (stddev / median).

## 10.7 `src/judge/checkers.ts` — output sahi hai ya nahi

@@code src/judge/checkers.ts 12-25

Checker config **discriminated union** hai — `mode` field ke hisaab se baaki fields. `float` mode mein epsilon default 1e-6; `custom` mein language (python/cpp) aur source (max 64 KB). Zod `.default()` aur `.max()` se API level validation.

@@code src/judge/checkers.ts 44-97

- **44 `normalize`:** CRLF → LF, aakhri newlines hatao (Windows wale users ka `\r\n` WA na ban jaye).
- **45 `tokens`:** whitespace se split — competitive programming ka standard: extra spaces/newlines matter nahi karte.
- **48–64 `firstDiff`:** pehli alag line (1-based), dono sides 120 chars tak truncate (100 MB output bhi safely dikha sakein). `<end of output>` agar ek side chhoti hai.
- **66–73 `floatEqual`:** absolute **ya** relative epsilon — `|x-y| ≤ eps` ya `|x-y| ≤ eps × max(|x|,|y|)`. Bade numbers (1e12) ke liye relative zaroori hai. Non-numeric tokens exact compare.
- **75–97 `checkBuiltin`:** exact / tokens / float. Token count alag ho toh message "expected 3 tokens, got 2". Custom yahan kabhi nahi chalta — throw.

## 10.8 `src/judge/steps.ts` — compile aur custom checker

@@code src/judge/steps.ts 20-43

- Memory 768 MB, CPU 15 s, wall 30 s, output 64 KB.
- Fail = non-zero exit, signal, ya wall timeout.
- Output `cleanCompileOutput()` se saaf (container paths hatao).
- Timeout/OOM ho toh message prefix: "compilation exceeded its time limit" — compiler bomb (template explosion) ka clear explanation.

@@code src/judge/steps.ts 45-121

**Custom checker kyun alag sandbox mein? (line 45):** Checker problem setter ka code hai — "trusted" lagta hai, par code toh code hai. Agar problem setter ka account hack ho jaye ya checker mein bug ho, toh woh host par nahi chalna chahiye. Checker ek alag container mein, user program se alag (user checker ko tamper na kar sake).

- **60–63:** sirf un runs ko check karo jo cleanly khatam hue.
- **67–86:** pehli baar: checker container acquire, compile (agar C++), memory 256 MB.
- **87–91:** har test ke liye teen files: `in_N`, `exp_N`, `out_N`.
- **97–102:** command: `checker in_N exp_N out_N` — testlib-style convention.
- **113–119:** exit 0 = AC, exit 1 = WA, kuch aur = **IE** (checker ki galti, user ki nahi). Checker ki pehli stdout line message ban jaati hai.

## 10.9 `src/judge/explain.ts` — Feature D

@@code src/judge/explain.ts 40-61

**`cleanCompileOutput`:** `/work/main.cpp:3:5: error` → `main.cpp:3:5: error`. System headers `<system>/`, temp paths `<tmp>`. 8000 chars max. User ko container internals nahi dikhne chahiye (information leak bhi kam).

**`SIGNAL_TEXT`:** har signal ka insaani matlab. SIGSYS ke liye "sandbox seccomp policy forbids" — isliye Cage dangerous syscalls par EPERM ki jagah SIGSYS deta hai: explanation clear hota hai.

@@code src/judge/explain.ts 63-140

**Highlights:**

- **AC (72–73):** CPU, wall, memory, aur agar re-run hua toh samples: *"CPU time was near the limit, so it was re-run 2 more time(s); the median of [980, 1010, 990] ms was used."*
- **WA (74–84):** first difference line + hint "edge cases, overflow, output format".
- **TLE (85–101):** smart part — agar CPU limit ke 50% se kam hai par TLE hua, toh woh **wall** timeout tha: *"The program used little CPU, so it was waiting, not computing."* Hint: input ka intezaar, sleep, deadlock. Warna: "algorithm too slow".
- **MLE (102–106):** signal 9 ho toh "cgroup memory limit reached and kernel OOM killer stopped it".
- **RE (112–131):** signal ka text + stderr ki last 3 lines + signal-specific hint (SIGSEGV → out-of-bounds / null / deep recursion).
- **IE:** "not your fault".

Saare functions **pure** hain (no I/O) — isliye `tests/unit/explain.test.ts` mein har verdict ka unit test hai.

# Chapter 11 — Queue aur Reliability: tasks.ts, worker.ts, schema, pool, janitor

Yeh chapter distributed systems interviews ke liye gold hai: SKIP LOCKED, leases, heartbeats, fencing tokens, exactly-once, dead-letter queue, graceful shutdown.

## 11.1 Schema — `migrations/001_init.sql`

@@code migrations/001_init.sql 40-92

**Important columns:**

- **`submissions.idempotency_key` + `UNIQUE (user_id, idempotency_key)` (line 47, 58):** same user, same key → database level par duplicate impossible. Postgres mein NULL unique constraint mein distinct maana jata hai, toh bina key wali submissions free hain.
- **`status` CHECK (line 48):** sirf `queued, running, done, dead`.
- **`verdict_writes` (line 55):** har verdict write par +1. Chaos test assert karta hai ki har submission ka yeh **exactly 1** hai — yeh "exactly once" ka proof hai.
- **`tasks.submission_id UNIQUE` (line 80):** ek submission ka ek hi task.
- **`attempts` (line 82):** har claim par +1 — **fencing token**.
- **`lease_until` (line 84):** ownership kab tak.
- **`available_at` (line 85):** retry backoff — task is time se pehle claim nahi hoga.
- **Partial indexes (line 91–92):** `tasks_claim_idx ... WHERE state = 'queued'` — index sirf queued rows ka, chhota aur fast. `tasks_lease_idx ... WHERE state = 'running'` — reaper ke liye.

## 11.2 `claim()` — SKIP LOCKED

@@code src/queue/tasks.ts 27-44

**Yeh query samjho, interview mein zaroor puchenge:**

```sql
UPDATE tasks SET state='running', attempts=attempts+1, worker_id=$1, lease_until=now()+30s
 WHERE id = (SELECT id FROM tasks WHERE state='queued' AND available_at <= now()
              ORDER BY id FOR UPDATE SKIP LOCKED LIMIT 1)
 RETURNING id, submission_id, attempts
```

- Inner `SELECT ... FOR UPDATE` sabse purana queued task **lock** karta hai.
- **`SKIP LOCKED`:** agar woh row kisi aur worker ne already lock ki hai, toh **wait mat karo, agla row lo**. Bina iske, 4 workers ek hi row par line mein khade rehte (contention).
- Outer `UPDATE` atomically state, attempts, worker, lease set karta hai.
- `ORDER BY id` — FIFO.
- Same transaction mein submission ka status `running`.

## 11.3 Lease renew aur fenced finalize

@@code src/queue/tasks.ts 46-99

**`renewLease` (46–54):** `WHERE id AND attempts AND worker_id AND state='running'` — sirf current owner hi renew kar sakta hai. `false` return matlab "tumhara task chhin gaya".

**`finalize` — exactly-once ka dil (56–99):**

1. **59–64:** pehle task ko `done` karo **sirf agar** `(id, attempts, worker_id, state='running')` match. Agar zombie worker hai (lease expire hua, reaper ne requeue kiya, doosre worker ne claim karke attempts badha diya) → rowCount 0 → `return false` → poora transaction rollback, kuch nahi likha.
2. **65–84:** purane results delete, naye insert (agar pehle partial attempt ne kuch likha tha).
3. **85–91:** submission update with `verdict_writes = verdict_writes + 1` aur `WHERE status NOT IN ('done','dead')` — double safety.
4. **94:** `pg_notify` **transaction ke andar** — Postgres NOTIFY transactional hai: sirf commit hone par deliver hota hai. Leaderboard kabhi uncommitted verdict nahi dekhega.
5. **97:** reject hua toh counter `stale_completions_rejected` (dashboard par "fenced zombie writes" tile).

**Fencing token ka concept (Martin Kleppmann ki famous example):** Lock/lease akele kaafi nahi, kyunki ek process GC pause ya network delay mein atak sakta hai, lease expire ho jaati hai, par process ko pata nahi — woh jaag ke likh deta hai. Solution: har lease ke saath ek badhta number (token); storage sirf current token wale writes accept kare. Cage mein `attempts` yahi token hai aur Postgres storage hai.

## 11.4 Retry, dead-letter aur reaper

@@code src/queue/tasks.ts 101-153

- **`retryOrDeadLetter` (102–120):** infra failure par: `attempts >= maxAttempts (3)` → `dead`, warna `queued` with backoff `available_at = now() + attempts × 2 s` (linear backoff). Yeh bhi fenced hai.
- **`markSubmission` (122–135):** dead → submission `dead` + verdict IE (user ko clear "not your fault"); queued → submission wapas `queued`.
- **`reap` (138–153):** `state='running' AND lease_until < now()` wale tasks (worker mara ya hang) — `FOR UPDATE SKIP LOCKED` (do reapers ek row par na ladein) — requeue ya dead. Counter `reaper_requeued`.

**Dead-letter kyun?** "Poison message" — agar koi submission har baar Docker ko crash karwaye, toh infinite retry queue ko jam kar dega. 3 attempts ke baad hata do aur IE de do.

## 11.5 `src/queue/worker.ts` — worker loop

@@code src/queue/worker.ts 26-79

- **27 `id`:** `hostname:pid:random` — unique worker identity (fencing ke liye).
- **35–39 `start`:** machine multiplier DB se load.
- **41–45 `stop`:** `running = false` aur current loop khatam hone ka wait — **graceful**: naya claim nahi, in-flight submission poora.
- **51–68 loop:** claim; nahi mila → ek background analysis try (Features F/G sirf tab jab judging idle ho); woh bhi nahi → 200 ms sleep.

@@code src/queue/worker.ts 81-117

- **82–88 heartbeat:** `setInterval` lease ka 1/3 (30 s lease → 10 s). Ek beat miss ho jaye toh bhi lease bachi rahegi.
- **90–96:** submission aur problem load.
- **97–104:** `judge()` call.
- **105–106:** `finalize`; false → log "lease lost, verdict discarded by fence".
- **107–112:** koi bhi exception → `retryOrDeadLetter`.
- **113–115:** `finally` mein heartbeat band — warna timer leak.

## 11.6 Warm pool — `src/sandbox/pool.ts`

@@code src/sandbox/pool.ts 27-77

- **28 `idle`:** per language idle containers ki list.
- **47–56 `resize`:** target per language = clamp(min + ceil(queueDepth / languages), min, max). Reaper har 5 s queue depth dekh ke resize karta hai — load badhe toh zyada warm containers.
- **58–73 `acquire`:** sirf default HARDENED profile ke liye pool (ablation ko apne flags chahiye → cold). List se container nikalo, background refill trigger. Check: bachi hui lifetime is submission ke liye kaafi hai aur container 10 min se purana nahi. Warna destroy aur agla try. Kuch nahi mila → cold start (`coldMisses++`).
- **75–77 `release`:** **destroy, kabhi wapas pool mein nahi.** Yahi "single-use" guarantee hai.

@@code src/sandbox/pool.ts 79-106

- **83–85:** need = target − idle − already starting (double-start avoid).
- **90–94:** 768 MB se start (compile ke liye), role `pool`, lifetime 30 min.
- **97:** agar is beech pool band (shutdown) ho gaya toh turant destroy.
- **99–100:** Docker hiccup → ignore; agla acquire cold start kar lega. Pool **optimization** hai, correctness uspar depend nahi karti.

## 11.7 Janitor — `src/sandbox/janitor.ts`

@@code src/sandbox/janitor.ts 52-78

**`isOrphan` rules:**

1. Expiry label nikal gaya → orphan.
2. Container running/created nahi (exited) → orphan.
3. Doosre instance ka container → **chhod do** (rule 3 apply nahi).
4. Humara instance, task id numeric, aur woh task DB mein `running` nahi → orphan (worker mara, task reap/finish ho gaya).

**Bug story (comment line 8–11):** Test suite aur dev server ek hi Docker daemon share karte the par alag databases. Dev server ka janitor test ke containers dekhta — unka task id (jaise 17) dev database mein `running` nahi tha → "orphan" → delete! Tests randomly fail. Fix: `cage.instance` label = DATABASE_URL ka hash; task-state rule sirf apne instance par. Pure function `isOrphan` ka unit test bhi add hua.

**`sweepOrphans` (60–78):** saare `cage=1` containers list, unke task ids ke liye ek hi query (`id = ANY($1::bigint[]) AND state='running'`), orphans filter, ek `docker rm -f` mein sab, counter `janitor_kills`.

## 11.8 `src/main.ts` — sab ko jodna

@@code src/main.ts 16-62

- Pool enabled ho toh `WarmPool` banao aur warm up; provider = pool, warna cold.
- N workers start.
- Timer 1 (5 s): `reap()`, `reapAnalyses()`, pool resize.
- Timer 2 (15 s): `sweepOrphans()`.
- `stop()`: timers clear, workers graceful stop, pool drain (saare idle containers destroy).

@@code src/main.ts 64-89

SIGINT / SIGTERM → graceful shutdown: server close (naye requests nahi), background stop (in-flight finish), DB pool end, exit 0. `stopping` flag se double signal par double shutdown nahi.
