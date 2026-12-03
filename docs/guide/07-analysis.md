# Chapter 15 — Feature F: Complexity Analyser

## 15.1 Problem aur idea

Hidden tests ka sabse bada n agar 2,000 hai aur problem kehta hai n ≤ 200,000, toh O(n²) solution AC ho jayega. Complexity analyser program ko **khud** probe karta hai:

1. Problem ka **generator** doubling sizes par inputs banata hai: maxN/2^14, maxN/2^13, ..., maxN.
2. Submission (aur reference) har size par **3 baar** chalta hai, judge ke hi sandbox aur CPU clock par; **median** CPU time.
3. Har growth class ke liye curve fit: `t(n) = c + b·f(n)`, f ∈ {log n, n, n log n, n², n³}.
4. Best fit + jo classes "noise ke andar" hain (band) report; max n par CPU time **project**.

## 15.2 Maths — weighted least squares on relative error (interview favourite)

Hum `t = c + b·f(n)` fit kar rahe hain — `c` fixed cost (interpreter start-up, input header padhna), `b` per-element cost.

**Normal least squares ki problem:** Agar points 2 ms se 2000 ms tak hain, toh squared error mein 2000 ms wala point hi dominate karega (uska error 1000× bada). Chhote points ka koi asar nahi.

**Fix: relative error.** Hum minimize karte hain Σ ((ŷ − t)/t)² — yaani har point ka **percentage** error. Yeh weighted least squares hai with weight w = 1/t². Ab 2 ms aur 2 s wale points barabar count hote hain.

Closed form (2×2 normal equations): S_w = Σw, S_f = Σw·f, S_ff = Σw·f², S_t = Σw·t, S_ft = Σw·f·t. Determinant D = S_w·S_ff − S_f². Phir:

- b = (S_w·S_ft − S_f·S_t) / D
- c = (S_ff·S_t − S_f·S_ft) / D

@@code src/analysis/complexity.ts 57-89

- **64–65:** t ko kam se kam 1 ms (divide by zero se bachav), weight = 1/t².
- **73–75:** normal equations solve.
- **77–80:** agar c negative aaye (fixed cost negative nahi ho sakta) → c = 0 rakh ke origin se fit: b = S_ft / S_ff.
- **81–82:** b ≤ 0 ya non-finite → yeh model fit nahi hota (error = ∞).
- **84–88:** root-mean-square relative error (0.05 = 5%).

## 15.3 Signal region — Java JIT ka bug

@@code src/analysis/complexity.ts 105-119

**Kahani (comment line 108–114):** Java mein O(n²) loop pehle 27–54 ms par 250× range of n tak flat raha (JVM start-up + JIT warm-up: shuru mein interpreted, phir compiled — per-step cost girti hai), phir ×2, ×2.9, ×3.7 per doubling badha. Saare points fit karne par analyser ne O(n) bola — **galat**.

**Fix:** "floor" = sabse chhota time. Sirf woh points fit karo jo floor ke **4× se zyada** hain (aur floor + 8 ms se zyada) — yeh signal region hai, jahan asli kaam start-up se bada hai. Kam se kam 3 aise points chahiye, warna saare points. Evaluation 10/12 se **11/12** ho gaya.

## 15.4 `fitComplexity` — band aur "too fast"

@@code src/analysis/complexity.ts 121-154

- **126–127:** poore range mein growth < 8 ms → **"too fast to measure"**. Fast C++ O(n log n) 200,000 par bhi sirf kuch ms leta hai — timing noise mein koi signal nahi. Jhootha guess dene se better hai mana karna.
- **130:** har model fit, error se sort.
- **133:** tolerance = max(1.35 × best, best + 0.03). Jo classes is tolerance ke andar → `ambiguousWith`. CPU noise kuch % hota hai (stability doc), isliye 3 percentage points ka absolute slack.
- **140:** agar band mein 4 ya zyada classes (5 mein se) → koi information nahi → "too fast".
- **142–145 localExponent:** aakhri do points ke beech log-log slope: log((t₂−c)/(t₁−c)) / log(n₂/n₁). ≈1 linear, ≈2 quadratic. User ko "time ×4.2 per doubling" isi se dikhta hai (2^exponent).

**O(n) vs O(n log n) aksar band kyun?** 1,000 se 200,000 tak log n sirf 10 se 17.6 badhta hai — 1.76×. Noise ke saath n aur n log n alag karna genuinely mushkil hai. Isliye "O(n) – O(n log n)" bolna **honest** hai.

## 15.5 Size ladder aur projection

@@code src/analysis/complexity.ts 160-189

- **`project`:** fitted model se kisi bhi n par predicted time: c + b·f(n).
- **`rank`:** classes ka order (flat = −1) — reference se compare karne ke liye.
- **`bandLabel`:** band ko sort karke "lowest – highest" label.
- **`sizeLadder`:** maxN / 2^k for k = 14..0, unique, sorted. **14 steps kyun?** Cubic program jaldi limit cross kar deta hai — use limit se pehle kam se kam 3 points chahiye. Pehle ladder chhota tha aur cubic ke paas 2 hi points the; isliye 14 kiya.

## 15.6 `src/analysis/runComplexity.ts` — orchestration

@@code src/analysis/runComplexity.ts 70-120

- **73–80:** har program ki limit = problem limit × language × machine; analysis mein **2× limit** tak chalne do, taaki pehla too-slow size bhi measure ho (sirf kill nahi).
- **82–87:** teen sessions **alag containers** mein: generator, submission, reference. `openAll` — koi ek fail ho toh baaki band.
- **89–97:** generator har size ke liye input banata hai (`n 0 1` — maxv 0 = full range, seed 1). Generator fail → `AnalysisError` (user-level, retry nahi).
- **98–109:** dono programs measure.
- **117–119:** `finally` mein saare sessions close (containers destroy).

@@code src/analysis/runComplexity.ts 141-174

- **142:** har size par 3 runs (same input).
- **144–148:** TLE ke alawa koi failure (RE, MLE, WA nahi — yahan WA check nahi hota) → `failure`, ruk jao.
- **149–153:** TLE (2× limit par kill) → sirf lower bound pata hai → fit mein use nahi, `exceededAt`.
- **154–159:** median CPU point add; limit cross → `exceededAt`, ruk jao (aage aur bada hi hoga).
- **161–173:** fit; agar max n tak nahi pahunche toh projection. **Clamp (line 166–171):** projection kabhi already-measured time se kam nahi ho sakti — growth monotone hai. (Bug fix: ek fit ne measured 6 s ke baad projected 4 s bola tha.)

## 15.7 Verdict sentence

@@code src/analysis/runComplexity.ts 184-237

Chaar verdicts: `ok`, `too-slow`, `slower-than-reference`, `inconclusive`.

- Failure / no fit → inconclusive.
- Sentence: "Your program grows like O(n²) (time ×4.2 per doubling of n); the reference grows like O(n) – O(n log n)."
- Limit cross hua ya projection limit se upar → **too-slow**: "...It exceeded the 3.3 s CPU limit at n = 50,000; projected at the maximum n = 200,000: ~115.8 s."
- **slower-than-reference (226–235):** sirf jab **dono** fits measurable (flat nahi) aur submission ke band ka **sabse chhota** class reference ke band ke **sabse bade** class se bhi bada ho. Yaani overlap bilkul nahi. Bug fix: pehle reference "flat" (too fast) aata toh uska rank −1 tha aur har submission "slower" lagta — galat verdict. Ab flat ke saath compare hi nahi karte.

## 15.8 Evaluation (`docs/analysis-results.md`)

12 programs jinki true complexity pata hai (`tests/fixtures/analysisSamples.ts`):

| Metric | Result |
|---|---|
| Exact best fit | 7/12 |
| True class inside reported band | **11/12** |
| Declined ("too fast to measure") | 1/12 (C++ sort+unique) |
| Wrong class reported | **0/12** |

Interview line: *"Mera analyser 'galat' kabhi nahi bola; jab pakka nahi tha toh band diya ya mana kiya. Accuracy maine aise programs par measure ki jinka jawab pehle se pata tha."*

# Chapter 16 — Feature G: Counterexample Finder

## 16.1 Idea

Submission aur reference ko generated inputs par chalao, outputs compare karo (problem ke hi checker se). Pehla mismatch milte hi **shrink** karo taaki sabse chhota failing input mile — jaise QuickCheck / Hypothesis jaise property-testing tools karte hain, ya competitive programmers ka "stress test".

## 16.2 Generator contract (`migrations/002_analysis.sql`)

Generator stdin par `n maxv seed` padhta hai aur **ek valid input** print karta hai — size n, values [−maxv, maxv] (maxv 0 = full range).

@@code src/cli/seedAnalysis.ts 12-20

**Shrinking generator space mein kyun, text par kyun nahi?** Agar input text se tokens delete karein ("5\n1 2 3 4 5" → "5\n1 2 3"), toh format toot jata hai (n = 5 par sirf 3 numbers) — reference bhi crash karega, false failure. Generator se chhota n / chhota maxv maango → har candidate **valid by construction**.

## 16.3 `src/analysis/search.ts` — search plan (pure)

@@code src/analysis/search.ts 15-65

- **SIZES:** 1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 30 (maxN se zyada nahi).
- **VALUE_BOUNDS:** 1, 2, 3, 5, 10, 100, 1e9.
- **Phase 1:** har (n, maxv) combination, chhote se bade, 2 seeds each. Pehli failing batch par ruko.
- **Step A — shrinkSizePlan:** same maxv, har chhota n, **30 seeds** each. 30 kyun? Kuch bugs ko "lucky draw" chahiye — jaise 32-bit overflow ke liye teen bade positive numbers ek saath.
- **Step B — shrinkValuePlan:** naya n rakh ke, har chhota maxv, 30 seeds.
- **`smaller()`:** pehle n chhota, phir maxv chhota, phir input text chhota.

Yeh **delta debugging** jaisa hai — ek dimension at a time minimize. Pehle ek hi step tha; integer overflow case mein minimal nahi mil raha tha, isliye do-step kiya.

## 16.4 `src/analysis/runCounterexample.ts`

@@code src/analysis/runCounterexample.ts 45-105

- **46–49:** reference zaroori; custom checker supported nahi (built-in checkers only).
- **56–66:** teen sessions. **Reference ko 3× time** — slow machine par reference TLE ho ke case skip na ho.
- **70–79 evaluate:** generator se inputs; reference aur submission **parallel** (`Promise.all`).
- **86–89:** reference fail hua → case **skip** aur count. Generator ne constraints ke bahar input banaya — submission ki galti nahi.
- **90–92:** submission ka run classify; OK hai toh checker (reference output = expected).

@@code src/analysis/runCounterexample.ts 107-161

- **search():** plan ko 24 ke chunks mein (ek docker exec mein 24 runs); pehle failing chunk mein sabse chhota failure.
- **122–133:** phase 1 mein kuch nahi mila → *"No difference from the reference in 168 generated tests... This is evidence, not proof, of correctness."* — honest wording.
- **135–139:** shrink A, phir shrink B, best rakho.
- **141–147:** output 4 KB tak truncate.

**Summary example:** *"Your program gives a wrong answer on an input of size n = 1 with values within ±1: "1 / -1". Expected "-1", got "0". Found after 24 generated tests (already the smallest possible case)."*

## 16.5 Security: answer oracle

Counterexample finder reference ka output dikhata hai. Contest ke dauraan koi bhi galat code bhej ke reference ke answers nikaal sakta hai. Isliye `services/analyses.ts` mein **running contest par 403 `contest_running`**. Hidden testcases kabhi reveal nahi hote — sirf generated inputs.

## 16.6 `src/analysis/session.ts` — ProgramSession

@@code src/analysis/session.ts 46-81

Ek program = ek container = ek baar compile = bahut saare inputs. Teen sessions kabhi container share nahi karte — submission reference ya generator ko **dekh ya badal** nahi sakta (dono problem setter ke secrets hain). Compile fail → `AnalysisError` (user-level, retry nahi). Memory compile ke baad shrink.

## 16.7 Analyses queue aur job

Analyses ki apni table hai (`analyses`) with **same design as tasks**: SKIP LOCKED claim, lease + heartbeat, `attempts` fencing, reaper. Do farak:

1. `UNIQUE (submission_id, kind)` — same analysis dobara maango toh wahi job (dedupe). Failed ho toh `ON CONFLICT DO UPDATE ... WHERE state = 'failed'` se re-queue.
2. **Low priority:** worker sirf tab analysis uthata hai jab koi judging task wait nahi kar raha. Judging latency-sensitive hai; analysis ~3–50 s ka background kaam.

@@code src/queue/analysisJob.ts 15-44

`AnalysisError` (user-level: compile fail, generator fail) → permanent `failed`. Baaki errors (Docker) → retryable. `finishAnalysis` fenced — reaped worker purana result overwrite nahi kar sakta.

@@code src/services/analyses.ts 45-102

**Guards (request time par, taaki user ko turant clear error mile):** submission judged ho (409 `not_judged`), CE na ho, generator ho (409 `no_generator`), counterexample ke liye reference + built-in checker + contest nahi chal raha. `(xmax = 0) AS inserted` ek Postgres trick hai: insert hua ya conflict-update, pata karne ke liye.

## 16.8 Evaluation

| Sample | Mila? | n (smallest possible) | Input | Time |
|---|---|---|---|---|
| Kadane from 0 (Python) | yes | 1 (1) | `1 / -1` | 2.6 s |
| Kadane from 0 (JS) | yes | 1 (1) | `1 / -1` | 3.1 s |
| Prints max element | yes | 2 (2) | `2 / 1 1` | 6.4 s |
| Ignores last element | yes | 2 (2) | `2 / -1 1` | 4.9 s |
| 32-bit overflow (C++) | yes | 4 (3) | 4 bade numbers | 26.2 s |
| Counts abs(x) | yes | 2 (2) | `2 / -1 1` | 5.2 s |
| Correct Kadane (C++) | no (sahi) | — | — | 14.0 s |
| Correct sort+unique | no (sahi) | — | — | 13.2 s |

**6/6 bugs mile, 0 false alarms, 5/6 minimal.** Overflow mein n = 3 possible tha par 4 mila — teen numbers ka sum 2³¹ cross karna random mein rare hai. Honestly report kiya.

# Chapter 17 — Languages: languages.ts aur Images

## 17.1 Languages as data

@@code src/languages.ts 7-23

Judge kabhi `if (lang === 'java')` nahi likhta. Har language ki saari quirks data mein: image, source file, compile argv (ya null), run argv (`{memoryMb}` placeholder), time multiplier, memory overhead, OOM markers. **Naya language = ek entry + ek Dockerfile.**

@@code src/languages.ts 59-117

## 17.2 Har language ki kahani (interview mein bahut kaam aayegi)

**Java (line 59–83):**
- Class ka naam `Main` hona chahiye (`Main.java`).
- `-XX:-UsePerfData`: JVM `/tmp/hsperfdata_*` likhna chahta hai, par root read-only hai.
- `-XX:+UseSerialGC`: ek GC thread; warna har core ke liye GC thread → CPU time inflate.
- **False MLE bug:** JVM ka RSS memory-mapped JDK files (`lib/modules`, `libjvm.so`) bhi count karta hai — same allocation-free loop ne 37 MB se 176 MB tak RSS dikhaya! Fix: heap `-Xmx` = exactly problem limit (zyada allocate → `OutOfMemoryError` → MLE via oomMarker), aur 160 MB overhead JVM ke liye. Java effectively heap par judge hota hai.

**Go (line 84–95) + `images/go/gobuild.sh`:**

@@code images/go/gobuild.sh 1-7

- Problem: Go 1.20+ standard library source mein ship hoti hai; `go build` ko **writable build cache** chahiye. Fresh read-only container mein har submission `fmt`, `os`, `bufio` recompile karta tha — **21 s CPU** 1 CPU par. Pre-warmed read-only cache silently ignore ho gaya.
- Fix: Dockerfile mein stdlib ek baar compile, `importcfg` file banao (har package → uski `.a` archive), phir compiler aur linker **seedha** call karo — wahi jo `go build` andar karta hai. Result: **91 ms**.

**C# (line 96–106):** .NET SDK ko project file aur NuGet restore chahiye — har build slow. Isliye Mono `mcs` (C# 7). **Bug:** Mono apne threads ki priority set karta hai (`sched_setscheduler` / `sched_setparam`); seccomp ne EPERM diya, aur Mono ne warning **stdout** par print ki → output mein extra line → sahi program ko WA! Fix: `sched_setparam`, `sched_setscheduler`, `sched_setattr` allow. Safe kyun? Priority **badhane** ya real-time policy ke liye `CAP_SYS_NICE` (dropped) ya `RLIMIT_RTPRIO > 0` (Docker default 0) chahiye — toh program sirf apni priority **kam** kar sakta hai. Phir poora attack suite dobara chalaya — **41/41** abhi bhi contained.

**Rust (line 107–117):** `rustc -O`. **Test bug:** TLE test ka infinite loop LLVM ne optimize karke hata diya (side effect nahi tha)! Fix: `std::hint::black_box` — compiler ko "yeh value use hoti hai" bolta hai.

**Python ×3, JS ×2:** interpreted languages slow hain; multiplier se fair. Overheads: Python +16 MB, Node +48 MB (V8 heap baseline).

## 17.3 Measured cost (`docs/languages.md`)

| Language | Compile CPU | Run CPU (A+B) | Peak memory | Image |
|---|---|---|---|---|
| C++17 | 235 ms | 2 ms | 12.6 MB | 536 MB |
| Python 3.12 | — | 12 ms | 12.7 MB | 178 MB |
| Node 20 | — | 25 ms | 38.9 MB | 314 MB |
| Java 21 | 1000 ms | 68 ms | 39.9 MB | 644 MB |
| Go 1.24 | 91 ms | 3 ms | 12.7 MB | 768 MB |
| C# (Mono) | 143 ms | 14 ms | 16.3 MB | 266 MB |
| Rust 1.85 | 286 ms | 2 ms | 12.7 MB | 1044 MB |

## 17.4 Dockerfiles ka common pattern

@@code images/java/Dockerfile 1-9

- Base `python:3.12-slim` (supervisor ke liye Python chahiye).
- Toolchain install, apt lists delete (image chhota).
- `find / -xdev -perm /6000 -type f -exec chmod a-s {} +` — **saare setuid/setgid bits hatao**. Agar koi setuid binary (jaise `su`, `passwd`) bachi rehti toh privilege escalation ka raasta hota.
- `/work` aur `/cage` dirs, supervisor copy, default CMD idle.

# Chapter 18 — 200-Problem Bank

## 18.1 Format

@@code src/bank/index.ts 14-30

Har problem: slug, title, difficulty, tags, statement, `gen(r, level)` (6 levels: 0 = tiny ... 5 = max), `solve(input)` TypeScript solver, aur `py` — ek **independent** Python editorial.

## 18.2 Deterministic random — mulberry32

@@code src/bank/index.ts 32-66

Seed slug se (FNV-1a hash: `h = (h ^ ch) × 16777619`). Har machine par same tests — `Math.random()` use karte toh har `cage bank` par alag tests banti. `mulberry32` chhota, fast, achhi distribution wala 32-bit PRNG hai. `shuffle` Fisher–Yates hai.

## 18.3 Ek example problem

@@code src/bank/math.ts 40-44

## 18.4 Correctness: do independent implementations

@@code src/bank/index.ts 87-113

- Expected outputs **TypeScript solver** se.
- `npm run bank:verify` har **Python editorial** ko asli sandbox mein judge karta hai in outputs ke against. Problem tabhi "verified" jab independent solution **Accepted**. Do alag languages, alag implementations — dono mein same bug hona unlikely. **200/200 verified.**
- Example test 1 se statement mein automatically append.
- Limits: 1000 ms default, 256 MB, **4096 KB output** (pehle 1 MB tha — badi outputs wali problems OLE de rahi thi).

**Bugs jo verification ne pakde:** sum-of-divisors mein precision bug (JS numbers 2⁵³ ke upar exact nahi — BigInt chahiye); `Math.max(...hugeArray)` stack overflow (spread bade arrays par) → `reduce`; connected-components TS solver quadratic tha; is-rotation Python editorial quadratic tha; Dijkstra test 4 MB input limit cross kar raha tha → m = 1.5e5 aur har problem load par validate.

## 18.5 Loading — `cage bank`

`src/cli/bank.ts` har problem ko `problemInput.parse()` (wahi Zod schema jo `POST /problems` use karta hai) se validate karta hai aur slug se **upsert** — idempotent, kitni bhi baar chalao. Distribution: **114 easy, 71 medium, 15 hard**, 40+ tags (math, arrays, strings, graphs, dp, greedy, binary-search, ...).
