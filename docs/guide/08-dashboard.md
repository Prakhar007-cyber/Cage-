# Chapter 19 — Web Dashboard

## 19.1 Design choices

- **No framework, no build step:** vanilla ES modules (`<script type="module">`), Express `express.static` se `/dashboard` par serve. `/` redirect karta hai `/dashboard/` par.
- **Sirf public API use karta hai** + teen chhote read-only helpers (`src/api/dashboard.ts`). Yaani dashboard koi "secret backdoor" nahi — jo dashboard karta hai woh `curl` se bhi ho sakta hai.
- **Numbers kabhi UI mein hardcode nahi:** Proof tab ke tables `README.md` aur `docs/ablation-results.md` se **request time par parse** hote hain. Docs update → dashboard automatically update. Drift impossible.

## 19.2 Tabs

| Tab | File | Kya dikhata hai |
|---|---|---|
| Live system | `overview.js` | Health, queue depth, in-flight, dead-letters, p50/p99 wait aur run, reaper requeues, fenced zombie writes, janitor kills, warm pool hits, verdict mix, recent feed (click → explanation) |
| Problems | `problems.js` | 200 bank + demo problems; search, difficulty/tag filter; **Solve** → Run code tab |
| Run code | `run.js` | Editor, 7 languages, presets, statement, Load editorial, Submit, Retry same key, Burst ×8, analysis panel |
| Attack lab | `lab.js` | 41 attack cards; Run (ek at a time) ya Run all; source dekho |
| Proof | `lab.js` | Pipeline, measured results, ablation matrix (docs se) |
| Leaderboard | `board.js` | ICPC board, SSE live |

## 19.3 XSS se bachav — `lib.js`

@@code dashboard/lib.js 1-24

Dashboard user ka source code, stderr, user ids dikhata hai — sab attacker-controlled. Agar koi stderr mein `<script>...</script>` print kare aur hum `innerHTML` mein seedha daal dein → XSS. Isliye **har user text `esc()` se** jata hai: `& < > " '` → HTML entities. `api()` wrapper error shape (`body.error.message`) ko Error mein badalta hai.

@@code dashboard/lib.js 112-125

**`follow()`:** submission ko 400 ms par poll karta hai jab tak `done`/`dead` na ho (max 600 baar = 4 min). Simple polling kyun, SSE kyun nahi? Ek submission ka status sirf kuch seconds badalta hai; polling simple aur reliable hai. Leaderboard ke liye SSE hai kyunki woh bahut logon ko continuously chahiye.

**`isListed`:** shared dev DB mein integration tests apni fixture problems banate hain; dashboard sirf bank (difficulty wali) aur 5 demo problems dikhata hai.

## 19.4 Idempotency demo — `run.js`

@@code dashboard/run.js 94-163

- **`send` (94–107):** `X-User-Id` aur `Idempotency-Key` headers. Returns `{http, body}` — **bug fix:** pehle `{...body, status: res.status}` tha, par body ka apna `status: 'queued'` field HTTP status ko overwrite kar deta tha aur log mein "HTTP queued" dikhta tha!
- **`buildRequest` (109–121):** har submit par naya `crypto.randomUUID()` key.
- **`submit` (123–141):** send → `follow()` → final submission par analysis panel.
- **`retrySameKey` (143–152):** **same** request (same key) dobara → server 200 aur same id. Interviewer ko live dikhao: "network retry se duplicate submission nahi banta."
- **`burst` (154–163):** 8 alag keys ek saath — Live system tab par queue depth badhti dikhegi; rate limit hit ho toh pehla rejection message.

## 19.5 SSE client — `board.js`

@@code dashboard/board.js 40-48

`EventSource` browser ka built-in SSE client hai. Connection toote toh **automatically reconnect**. `leaderboard` named event par board render.

## 19.6 Analysis panel aur chart — `analysis.js`

@@code dashboard/analysis.js 50-71

Button → `POST /submissions/:id/analyses` → 800 ms par `GET /analyses/:id` poll jab tak done/failed. Har poll par elapsed seconds ke saath render.

**Log-log SVG chart (`chart()`):** x-axis log₁₀(n), y-axis log₁₀(CPU ms). Log-log kyun? Power law t = n^k log-log par **seedhi line** hai jiska slope k hai — O(n) slope 1, O(n²) slope 2. Submission aur reference dono series, CPU limit ki horizontal line, aur max n par projected point. Koi chart library nahi — haath se SVG.

**Discoverability fix:** User ne A + B problem par code chalaya aur poocha "complexity analysis kahan hai?" — kyunki A + B ka generator nahi hai. Fix: bina generator wali problems par ek callout jo batata hai ki analysers `distinct` / `max-subarray` par kaam karte hain, aur ek click mein wahan switch + preset load.

## 19.7 Presets

`presets.js` mein har problem + language ke example programs: `sum` (A + B) ke liye har verdict (AC, WA, TLE, MLE, RE, OLE, CE) 7 languages mein; `distinct` aur `max-subarray` ke liye "AC but O(n²)" aur "AC but wrong" programs jo analysers dikhate hain. `presets-more.js` Java/Go/Rust analyser presets. `tests/integration/presets.test.ts` prove karta hai ki har "AC..." preset seeded hidden tests par sach mein Accepted hai — demo kabhi jhooth nahi bolega.

## 19.8 Attack runner safety — `src/api/dashboard.ts`

- **Path traversal:** attack ka naam URL se aata hai. `path.join('attacks', name)` karte toh `..%2F..%2Fpackage.json` se koi bhi file padh leta. Fix: naam ko **manifest mein lookup** karo; path kabhi user input se nahi banta. Integration test exactly yeh attack try karta hai aur 404 expect karta hai.
- **Mutex:** ek waqt par ek hi attack (`409 busy`) — dashboard ko load generator banne se roka.
- Attack sirf `runAttack()` se → poora hardened sandbox + host health check. **Kabhi host par nahi.**

# Chapter 20 — CLI, Scripts, Config aur Testing Strategy

## 20.1 `cage` CLI

`bin/cage.mjs` → `src/cli/index.ts`. Commands:

| Command | Kya karta hai |
|---|---|
| `cage migrate` | Migrations apply (har file ek baar, `schema_migrations` mein record) |
| `cage seed` | Demo problems + running contest + analyser demos |
| `cage bank` | 200 problems upsert |
| `cage submit <problem> <file>` | API par submit (extension se language) |
| `cage status <id>` / `cage explain <id>` | Verdict / plain-English explanation |
| `cage attack [--only name]` | Attack suite scorecard; koi fail → exit 1 (CI-friendly) |
| `cage ablate` | Ablation matrix (last run 702 s) → `docs/ablation-results.md` |
| `cage calibrate [--runs N]` | Machine multiplier |
| `cage stability <id> --runs 200` | Flip rate |

## 20.2 `src/config.ts` aur `src/db.ts`

@@code src/config.ts 13-34

Har env var Zod se: `num(def)` = coerce to int, non-negative, default. `WORKERS=abc` → startup par crash with clear message — "fail fast". Booleans `'0' | '1'` enum.

@@code src/db.ts 12-32

- **Line 13:** Postgres BIGINT (`int8`, type 20) ko `pg` default string deta hai (JS number 2⁵³ tak hi exact). Humare ids chhote hain, toh number parse.
- **`tx()`:** ek client checkout, BEGIN, callback, COMMIT; error → ROLLBACK + rethrow; `finally` → client release. Caller kabhi half-open transaction leak nahi kar sakta.

`migrate()` migrations ko naam ke order mein, har ek apne transaction mein, exactly once apply karta hai.

## 20.3 Testing pyramid

| Level | Kitne | Docker? | Kya cover |
|---|---|---|---|
| Unit | **82** | Nahi | Pure functions: flags, verdict priority, checkers, timing, scoring, explainer, attack classification, CPU charging, complexity fit, search plan, janitor rule, bank validation |
| Integration | **90** | Haan (real Postgres + Docker) | Har verdict 7 languages mein, custom checker, queue crash recovery, fencing, DLQ, idempotency, HTTP + SSE, analysers end-to-end, dashboard, presets |
| Chaos | 1 script | Haan | Random kills under load |
| Evaluation | 3 scripts | Haan | Analysers accuracy, bank verify, language bench |

**Design for testability:** Sabse important functions **pure** banaye — `buildRunArgs`, `classifyRun`, `chargedCpuMs`, `computeLeaderboard`, `explain`, `fitComplexity`, `phase1Plan`, `isOrphan`, `classifyAttack`, `diffAgainstBaseline`. Inhe Docker ke bina milliseconds mein test kar sakte hain. Side effects (Docker, DB) patli layer mein.

## 20.4 Queue crash test (integration)

`tests/integration/queue.test.ts` ek worker **process** start karta hai, submission bhejta hai, aur jab woh judge kar raha ho tab `SIGKILL`. Phir assert: lease expire → reaper requeue → orphan container janitor se hata → doosra worker judge karta hai → `verdict_writes = 1`. Fencing test: stale `ClaimedTask` (purana attempts) se `finalize` → false.

**Known caveat:** yeh test dev server chalte hue fail ho sakta hai (dev server ke workers aur janitor same DB mein interfere karte hain); isolated database par pass hota hai — README mein "best with DATABASE_URL pointing at a separate database".

## 20.5 Chaos test — `scripts/chaos.ts`

@@code scripts/chaos.ts 1-30

3 worker processes, 60 submissions (AC/WA/TLE, C++ aur Python mix). Jab tak sab terminal na ho: random worker `SIGKILL` (aur respawn) aur random sandbox container `docker kill`.

@@code scripts/chaos.ts 129-149

**Assertions:** har submission terminal; **har verdict exactly once** (`verdict_writes === 1`); har done verdict program ke expected verdict se match. Result: **60/60 terminal, 7 worker kills + 8 container kills, exactly once, 0 wrong.**

## 20.6 Benchmarks — `scripts/bench.ts`

- **Cold vs warm:** p50 first-result latency **611 ms cold → 395 ms warm**.
- **Throughput:** 0.94 / 1.27 / 1.54 submissions/s with 1 / 2 / 4 workers (5-test A + B). Linear nahi badha — **Docker Desktop daemon** bottleneck hai (har `docker exec`/`run`/`rm` daemon se guzarta hai).
- **Attack suite time** aur compile time bhi.
