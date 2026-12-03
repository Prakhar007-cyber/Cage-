# Chapter 25 — Interview Questions with Answers (Part 2)

## E. Complexity analyser aur counterexample finder

### Q51. Complexity analyser kaise kaam karta hai?
Generator doubling sizes (maxN/2^14 … maxN) par inputs banata hai; program 3 baar per size, median CPU; `t = c + b·f(n)` fit for log n … n³ by weighted least squares on relative error; best fit + noise band; max n par projection.

### Q52. Relative error kyun?
Plain least squares mein sabse bada point (2 s) chhote points (2 ms) ko dominate karta. Weight 1/t² se har point ka percentage error barabar count.

### Q53. O(n) aur O(n log n) alag kyun nahi kar paate?
1e3 se 2e5 tak log n sirf 1.76× badhta; CPU noise kuch % — signal noise ke barabar. Isliye band "O(n) – O(n log n)" — honest uncertainty.

### Q54. "Too fast to measure" kab aata hai?
Poori range mein growth < 8 ms, ya band mein 4+ classes. Fast C++ O(n log n) 2e5 par kuch ms leta hai.

### Q55. Java JIT problem kya thi?
Start-up aur interpreted→compiled transition se shuru ke points flat; saare points fit karne par O(n²) ko O(n) bola. Fix: signal region — sirf woh points jo floor ke 4× se upar.

### Q56. Projection kaise aur kya guarantee?
Fitted model se c + b·f(maxN), clamp ki measured max se kam na ho. Extrapolation hai, guarantee nahi — "projected" likhta hai.

### Q57. Analysis judge ke CPU clock par kyun?
Taaki "limit cross" ka matlab wahi ho jo verdict mein hota — same sandbox, same wait4 + cgroup measurement, same multiplier.

### Q58. Counterexample finder kaise shrink karta hai?
Phase 1: (n, maxv) chhote se bade, 2 seeds. Failure milte hi Step A: same maxv, har chhota n × 30 seeds; Step B: wahi n, har chhota maxv × 30 seeds. `smaller()` = n, phir maxv, phir text length.

### Q59. Text-level shrinking kyun nahi?
Tokens delete karne se format tootta (n = 5 par 3 numbers) — reference bhi fail, false positive. Generator parameter space mein shrink → har input valid by construction.

### Q60. Agar reference hi fail ho jaye?
Case skip aur count — generator ne constraints ke bahar input banaya, submission ki galti nahi. Reference ko 3× time diya taaki slow box par skip na ho.

### Q61. Contest ke dauraan counterexample kyun band?
Reference ke outputs reveal karta hai — answer oracle. 403 `contest_running`. Editorial bhi contest mein hidden.

### Q62. "No counterexample found" ka matlab?
Evidence, proof nahi. Sirf generator ki distribution aur ~400 tests tak. Summary yahi likhti hai.

### Q63. Accuracy kaise measure ki?
Known-answer fixtures: 12 complexity programs (true class pata), 8 counterexample programs (6 buggy with known minimal n, 2 correct). Complexity 11/12 band, 0 wrong; counterexample 6/6, 0 false alarms, 5/6 minimal.

### Q64. Analyses judging ko slow kyun nahi karte?
Worker sirf tab analysis claim karta jab koi judging task queued nahi. Alag table, same lease/fencing design.

### Q65. Generator, reference, submission ek container mein kyun nahi?
Submission reference/generator (setter secrets) padh ya badal sakta. Teen alag sandboxes.

### Q66. Yeh idea naya hai?
Pieces nahi — empirical complexity research tools mein hai, stress testing CP mein standard. Naya: dono automatically hardened judge ke andar, judge ke clock par, stated uncertainty aur measured accuracy ke saath.

## F. Languages

### Q67. Naya language add karna ho toh?
`languages.ts` mein ek entry (image, source file, compile/run argv, multiplier, overhead, OOM markers) + ek Dockerfile. Judge language names par branch nahi karta.

### Q68. Go compile 21 s se 91 ms kaise?
`go build` writable cache maangta; read-only container mein stdlib recompile. Stdlib image build time par compile, `importcfg`, compiler + linker direct.

### Q69. Java ka false MLE?
JVM RSS mein mmap'd JDK files; 37–176 MB variation. `-Xmx` = problem limit + 160 MB overhead; `OutOfMemoryError` → MLE.

### Q70. C# ke liye Mono kyun?
.NET SDK ko project file + NuGet restore har build — slow aur network chahiye. Mono `mcs` single file compile. Trade-off: C# 7.

### Q71. Rust TLE test kyun fail hua tha?
LLVM ne side-effect-free loop hata diya. `black_box` se fix.

### Q72. JVM flags `-XX:-UsePerfData` aur SerialGC kyun?
Read-only root par hsperfdata write fail; SerialGC ek GC thread — CPU time inflate nahi.

## G. API, design aur code quality

### Q73. Handlers thin kyun?
Validation + service call + response. Logic services mein — CLI aur tests reuse karte hain.

### Q74. Zod kyun?
Ek schema se runtime validation aur TypeScript type (`z.infer`). Config, request bodies, checker configs, bank validation — sab ek jagah.

### Q75. Error shape kya hai?
`{"error":{"code","message","details?"}}`. Machine-readable `code`, 500 par internals hidden.

### Q76. Rate limiter algorithm?
Token bucket per user, continuous refill. Limitation: in-memory per process.

### Q77. ORM kyun nahi?
Queue queries (SKIP LOCKED, fenced updates, ON CONFLICT, `xmax = 0`) visible aur exact chahiye. Raw SQL explainable.

### Q78. Kaunse design patterns use kiye?
Strategy / DI (`SandboxProvider`: cold vs warm), data-driven config (`languages.ts`, `HARDENED`), pure core + imperative shell, typed errors for control flow, transactional outbox jaisa (NOTIFY in tx), fencing token, pub/sub (LISTEN/NOTIFY + SSE).

### Q79. Pure functions par itna zor kyun?
Docker/DB ke bina millisecond unit tests: flags, verdicts, scoring, fitting, search plan, orphan rule. 82 unit tests.

### Q80. Files ~250 lines tak kyun?
Readability; har file ka ek kaam aur header comment. Bade files split kiye (graphs.ts → graphUtil.ts, presets.js → presets-more.js).

### Q81. XSS dashboard mein kaise roka?
Har user-controlled text `esc()` se before innerHTML.

### Q82. Path traversal kaise roka?
Attack naam manifest mein lookup; path kabhi user input se nahi. Test `..%2F..%2Fpackage.json` → 404.

## H. Testing aur measurement

### Q83. Testing strategy?
82 unit (pure, no Docker), 90 integration (real Postgres + Docker: every verdict × 7 languages, crash recovery, fencing, API, SSE, analysers, dashboard), chaos script, evaluation scripts jo docs generate karti hain.

### Q84. Chaos test kya karta hai?
3 worker processes, 60 submissions, random worker SIGKILL + container kill. Assert terminal, exactly once, correct. 7 + 8 kills, 0 wrong.

### Q85. Flaky tests ka koi experience?
Haan — integration tests dev server ke saath fail hote the; root cause janitor cross-instance deletion. Test ko "retry" nahi kiya, cause fix kiya.

### Q86. Throughput 4 workers par linear kyun nahi?
Docker Desktop daemon bottleneck: har run/exec/update/rm daemon se. 0.94 → 1.54 subs/s.

### Q87. Numbers kitne reliable hain?
Ek machine, Docker Desktop/WSL2. Har number ke saath run count aur conditions docs mein. Native Linux alag hoga.

### Q88. Warm pool ka benefit aur cost?
p50 611 → 395 ms. Cost: idle containers ki memory; pool start par problem pata nahi, isliye `docker update` (~80 ms) aur 768 MB start.

### Q89. Containers reuse kyun nahi?
Isolation: `/work` files, background processes, cache state agle user tak leak ho sakte. Single-use is a deliberate trade.

### Q90. Bank ki correctness kaise ensure ki?
Do independent implementations: TS solver se expected, Python editorial sandbox mein judge — 200/200 AC. Seeded PRNG, deterministic tests.

## I. OS / systems concepts (general)

### Q91. Namespace vs cgroup?
Namespace = kya dikhta hai (PID, net, mount, user...). Cgroup = kitna use kar sakte ho (memory, pids, CPU).

### Q92. OOM killer kaise kaam karta hai?
Cgroup memory.max cross aur reclaim fail → kernel ek process ko SIGKILL; `memory.events` mein `oom_kill` count.

### Q93. Zombie process kya hai?
Child mar gaya par parent ne `wait` nahi kiya — process table entry bachi. Supervisor idle mode SIGCHLD par reap karta hai; `zombies` attack pids-limit se contained.

### Q94. `setsid` kyun?
Child naya session/process group leader → `killpg` se poora tree ek saath maar sakte.

### Q95. RLIMIT_CPU soft aur hard?
Soft par SIGXCPU (catch ho sakta), hard par SIGKILL. Cage soft = ceil(kill point), hard = soft + 1.

### Q96. `--memory-swap` ka trick?
Yeh memory + swap total hai; `--memory` ke barabar = zero swap.

### Q97. SSE vs WebSocket vs polling?
SSE: server → client, plain HTTP, auto reconnect — leaderboard ke liye perfect. WebSocket: bidirectional, zaroorat nahi. Polling: ek submission ke status ke liye simple aur kaafi.

### Q98. Postgres NOTIFY transactional kaise?
NOTIFY commit par deliver hota hai; rollback → kabhi deliver nahi. Isliye leaderboard kabhi uncommitted verdict nahi dekhta.

## J. Behavioural aur follow-ups

### Q99. Agar dobara banana ho toh kya alag karte?
Shuru se instance labels aur pure orphan rule; analysers ke liye shuru se known-answer evaluation; Linux native machine par benchmarks; gVisor runtime option.

### Q100. Tumne kya seekha?
Security claims bina measurement ke sirf claims hain; "exactly once" ka matlab fenced writes hai; noise ko honestly report karna (bands, declines) jhoothe confident answer se better hai.

### Q101. Kisi cheez par galat the?
Haan — overflow bug ka ground truth (n = 2 socha, asli 3), aur maine socha tha CPU time contention-proof hai — 57% inflation mila. Dono measure karke correct kiye aur document kiye.

### Q102. Team mein kaise kaam karta?
Measurable claims aur docs se — har feature ke saath test aur generated report, taaki review "trust me" par na ho.

### Q103. Is project ka sabse proud moment?
Jab ablation ne mere apne seccomp profile ke bugs pakde — tool ne apne banane wale ko galat prove kiya; yahi uska purpose tha.

### Q104. 10,000 submissions per minute handle karne ho toh?
Pehle measure karo bottleneck kya hai — abhi Docker daemon hai. Phir: judge nodes horizontally (har node par apna Docker/containerd, workers same Postgres queue se claim karte hain — SKIP LOCKED multi-node par bhi kaam karta hai), `docker` CLI ki jagah containerd/runc API (process overhead kam), testcases nodes par cache, queue polling ki jagah NOTIFY wake-up, aur agar Postgres queue table hot ho jaye toh partitioning ya ek dedicated broker. API stateless hai, toh load balancer ke peeche scale; rate limit Redis mein.

### Q105. Kitna time laga aur scope kaise manage kiya?
Phases mein: core judge → queue reliability → features A–D → measurement → F/G → languages → bank → dashboard. Feature E jaan-boojh ke chhoda taaki measurement par focus rahe.

# Chapter 26 — 5-Minute Live Demo Script

**Setup (demo se pehle):** Docker Desktop on, `cd "D:\Project 2"`, `npm run dev`, browser mein `http://localhost:4100/`. Doosre heavy apps band (memory).

1. **Live system tab (30 s):** "Yeh health, queue depth, p50/p99, reaper requeues, fenced zombie writes, janitor kills — sab Postgres se live."
2. **Run code → A + B (60 s):** Python AC preset submit; per-test CPU/memory vs limit dikhao. Phir **TLE** aur **MLE** presets — explanation padho. **Retry same key** → "HTTP 200, same id — idempotency." **Burst ×8** → Live system par queue depth.
3. **Attack lab (60 s):** `read_shadow` ka source dikhao, Run → BLOCKED, host healthy. `fork_bomb` ya `orphan_cpu` chalao. "41/41 contained."
4. **Proof tab (45 s):** ablation matrix — "har row mein woh attack jo us flag ke bina escape karta hai; 9/11 proven, 2 honestly unproven."
5. **Analysers (90 s):** `distinct` problem, Python "AC but O(n²)" preset → AC. **Analyse complexity** → log-log chart, "O(n²), projected ~X s at n = 200,000". Phir `max-subarray`, "Kadane from 0" → AC → **Find counterexample** → "n = 1, input -1, expected -1, got 0".
6. **Problems tab (15 s):** 200 problems, filter, Solve → Load editorial.
7. **Close:** "Har number README aur docs mein generated reports se aata hai — dashboard bhi wahi padhta hai."

**Agar kuch fail ho:** calmly bolo kya hua aur kyun ho sakta hai (memory, Docker Desktop) — debugging dikhana bhi ek skill hai.

# Chapter 27 — Resume Lines aur Last-Minute Revision Sheet

## Resume bullets (numbers ke saath)

- Built **Cage**, a sandboxed code-execution and judging engine (Node.js/TypeScript, PostgreSQL, Docker) for **7 languages** with **8 verdict types**, judging on kernel CPU time (`wait4` + cgroup) inside hardened single-use containers.
- Proved sandbox security with a **41-attack suite (41/41 contained)** and a one-flag-at-a-time **ablation matrix proving 9 of 11 hardening settings necessary**; it found **2 bugs** in my own seccomp profile.
- Designed a **Postgres job queue** (`SKIP LOCKED`, leases, heartbeats, fencing tokens, dead-lettering); a chaos test with **15 random worker/container kills** across **60 submissions** wrote every verdict **exactly once, 0 wrong**.
- Cut verdict flip rate on near-limit code from **36% to 5%** (200 runs/mode) with median-of-3 borderline re-runs, and first-result latency from **611 to 395 ms p50** with a warm pool of single-use containers.
- Built a **complexity analyser** (weighted least-squares growth fitting; **11/12** in band, **0 wrong**) and a **counterexample finder** that shrinks failing inputs (**6/6 bugs found, 0 false alarms**), plus a **200-problem verified bank** and live dashboard; **82 unit + 90 integration tests**.

## Revision sheet — ek page mein poora project

| Topic | Yaad rakho |
|---|---|
| One-liner | Sandboxed judge, 7 languages; claims proven (41 attacks, ablation); beyond verdict (F, G) |
| Hardening | net none, read-only, tmpfs 64 MB, cap-drop, no-new-privs, seccomp, pids 64, mem=limit no swap, cpus 1, random uid, ulimits |
| Measurement | supervisor in container, `wait4` user+sys, `ru_maxrss`, cgroup `cpu.stat` (orphan child), `memory.events` (OOM) |
| Verdict priority | IE > OLE > MLE > TLE > RE > OK |
| Fairness | CPU time, wall backstop 2×+1 s, kill 1.3×+0.2 s, borderline 70–130% median of 3, calibration multiplier |
| Queue | SKIP LOCKED claim, 30 s lease, 10 s heartbeat, attempts = fencing token, reaper 5 s, 3 attempts → dead (IE), backoff attempts×2 s |
| Exactly once | fenced finalize + `verdict_writes = 1` asserted in chaos |
| Idempotency | key + UNIQUE + ON CONFLICT → 201 / 200 |
| Live board | pg_notify in tx → LISTEN hub → 250 ms debounce → SSE |
| Janitor | expired / exited / own-instance task not running; `cage.instance` = hash(DB URL) |
| Warm pool | pre-started, **single-use**, adaptive size; 611 → 395 ms |
| F | doubling ladder, 3 runs median, WLS relative error, signal region 4× floor, band, too-fast, projection clamp |
| G | generator space (n, maxv, seed), phase 1 + shrink n + shrink maxv (30 seeds), refused in running contest |
| Numbers | 41/41 · 9/11 · 36→5% · 611→395 ms · 0.94/1.27/1.54 · 60/60 exactly once · 11/12 · 6/6 · 200/200 · 82+90 · 21 s→91 ms |
| Limits | shared kernel, no auth, in-memory rate limit, polling, one laptop, generator-bounded analysers, no E |

**Aakhri salah:** Interview mein confidence ka source yeh nahi ki project perfect hai — yeh hai ki aap uski har line ka "kyun" aur har number ka "kahan se" jaante ho, aur limitations khud bolte ho. All the best!
