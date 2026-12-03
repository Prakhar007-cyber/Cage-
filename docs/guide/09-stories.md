# Chapter 21 — Bugs aur Unke Fixes (War Stories)

Interviewer ka favourite sawaal: *"Sabse mushkil bug kaun sa tha?"* Yeh chapter aapko 15+ asli kahaniyan deta hai. Har kahani STAR format mein bolo: **Situation → kya dikha (symptom) → root cause → fix → kaise verify kiya.**

## Security / sandbox

**1. Seccomp profile mein missing `capset` (ablation ne pakda).** Symptom: `no-new-privileges` ablation run mein koi container start hi nahi hua. Cause: no-new-privileges ON hone par runc filter se pehle capabilities drop karta hai (gap chhupa rehta); OFF hone par filter pehle lagta hai aur runc ka apna `capset` fail. Fix: `capset` allow (sirf privileges kam kar sakta hai). Lesson: proof tool ne apne author ki galti pakdi.

**2. New mount API par SIGSYS se runc crash.** Symptom: no-new-privileges ke bina `docker exec` fail. Cause: `runc exec` apni `/proc/self/exe` protection ke liye `open_tree`/`fsopen`/`fsmount` probe karta hai; yeh 7 syscalls kill-list mein the. Fix: in 7 par EPERM (runc fallback karta hai, attacker ke liye ab bhi denied). Documented in SECURITY.md.

**3. Mono scheduler warning → false WA.** Symptom: C# ka sahi program WA. Cause: Mono ne thread priority set karni chahi, seccomp ne EPERM diya, Mono ne warning **stdout** par print ki. Fix: `sched_setparam/sched_setscheduler/sched_setattr` allow (priority badhane ke liye `CAP_SYS_NICE` chahiye jo dropped hai). Verify: attack suite dobara — 41/41.

**4. Forged result via `/proc`.** Threat: user program same uid se supervisor ke stdout par fake `CAGE-RESULT` likh sakta tha. Fix: supervisor `PR_SET_DUMPABLE=0` + random nonce. `forge_result` attack ab BLOCKED.

**5. Detached child CPU chori (`orphan_cpu`).** `wait4` sirf waited children dekhta hai. Fix: cgroup `cpu.stat` compare, clearly zyada ho toh charge. Ab TLE.

**6. Shared uid → cross-sandbox fork failure.** `RLIMIT_NPROC` kernel-wide per uid. Fix: random uid per container.

## Reliability / infra

**7. Test suite aur dev server ek doosre ke containers delete kar rahe the.** Symptom: integration tests random fail jab `npm run dev` bhi chal raha ho. Cause: janitor ka "task not running" rule doosre database ke task ids ko apne DB mein dekh raha tha. Fix: `cage.instance` label (DATABASE_URL ka sha256), rule sirf apne instance par; `isOrphan` pure function + unit test. Design table mein documented.

**8. Go compile 21 s → 91 ms.** Cause: `go build` writable cache maangta hai; read-only container mein stdlib har baar recompile. Pre-warmed read-only cache silently ignore. Fix: stdlib image mein precompile, `importcfg`, compiler + linker direct. **230× faster.**

**9. Java false MLE.** Same loop ka RSS 37–176 MB (mmap'd JDK files). Fix: `-Xmx` = problem limit, +160 MB overhead, `OutOfMemoryError` → MLE marker.

**10. Rust TLE test pass nahi hua.** LLVM ne side-effect-free infinite loop delete kar diya (undefined behaviour optimisation). Fix: `std::hint::black_box`.

## Analysers

**11. Java JIT ne O(n²) ko O(n) dikhaya.** Start-up + JIT warm-up se pehle 250× range flat. Fix: signal region (≥ 4× floor). 10/12 → 11/12.

**12. Cubic program ke paas fit ke liye points kam.** Fix: ladder 14 steps (maxN/2^14 se shuru).

**13. Fast C++ par bekaar band "O(log n) – O(n³)".** Fix: growth < 8 ms ya band ≥ 4 classes → "too fast to measure" (honest decline).

**14. Projection measured se kam.** Fix: clamp — projection ≥ max measured time.

**15. "Slower than reference" false verdict.** Reference flat (rank −1) aaya toh har submission slower lagta. Fix: compare sirf jab dono non-flat.

**16. Overflow bug ka ground truth galat tha.** Maine socha tha 32-bit overflow ke liye n = 2 kaafi hai. Par generator ki values ±10⁹ tak hain: do values ka sum max 2×10⁹ hai, jo 2³¹ − 1 ≈ 2.147×10⁹ se **kam** hai. Overflow ke liye kam se kam **3** bade positive numbers chahiye — minimal n = 3. Lesson: evaluation ka ground truth bhi verify karo. Saath mein shrinking ko 2-step (pehle size, phir values) kiya, aur shrink seeds 30 kiye kyunki teen bade positive numbers ek saath random mein rare hain.

## Problem bank

**17. Precision bug (sum of divisors):** JS number 2⁵³ ke upar exact nahi → BigInt.
**18. `Math.max(...arr)` stack overflow** bade arrays par → `reduce`.
**19. OLE in bank problems:** output limit 1 MB se 4096 KB.
**20. Quadratic solvers:** connected-components TS solver aur is-rotation Python editorial quadratic the — verify step ne TLE pakda.
**21. Dijkstra test 4 MB input limit se bada:** m = 1.5e5 aur har problem load par validation.

## Dashboard

**22. "HTTP queued" log:** response body ka `status` field HTTP status overwrite kar raha tha → `{http, body}` return.
**23. Browser purana JS cache kar raha tha** demo ke time — navigate away karke reload force.
**24. Analysers "nahi mil rahe":** A + B ka generator nahi → callout + one-click switch.

# Chapter 22 — Measured Numbers (Yaad Karne Layak)

| Area | Number | Source | Kaise measure hua |
|---|---|---|---|
| Attacks | **41/41 contained**, host healthy har attack ke baad | `cage attack` | Har attack ke baad Docker daemon response + leftover containers |
| Ablation | **9/11** settings proven necessary | `docs/ablation-results.md` | Ek flag weak, poora suite, escapes compare; 702 s total |
| Verdict flips | **36.0% → 5.0%** | `docs/stability-7.md` | 200 judgings per mode, near-limit `spin.cpp` |
| Calibration noise | CV 6.7–8.0% | stability doc | idle machine, `cage calibrate` |
| Contention | ~**57%** CPU-time inflation at 4 parallel | `docs/benchmarks.md` | same program, 1 vs 4 parallel |
| Warm pool | **611 → 395 ms** p50 | benchmarks | first-result latency |
| Throughput | **0.94 / 1.27 / 1.54** subs/s (1/2/4 workers) | benchmarks | 5-test A + B |
| Chaos | **60/60**, 7 worker + 8 container kills, exactly once, 0 wrong | `npm run chaos` | |
| Complexity | **11/12** in band, **0 wrong**, 1 declined | `docs/analysis-results.md` | 12 known programs |
| Counterexample | **6/6** found, **0** false alarms, **5/6** minimal, 3–26 s | same | 8 programs |
| Languages | **7**, har ek ke AC/WA/TLE/MLE/RE/CE tests | `docs/languages.md` | |
| Go compile | **21 s → 91 ms** | languages doc | |
| Bank | **200/200** verified (114 / 71 / 15) | `docs/problem-bank.md` | independent Python editorial judged |
| Tests | **82 unit + 90 integration** | `npm test` | |

**Number bolne ka tareeka:** hamesha context ke saath — "ek laptop, Docker Desktop on Windows, 200 runs per mode". Bina context ke number ek claim hai; context ke saath evidence.

# Chapter 23 — Limitations aur Future Work

## Honest limitations

1. **Docker isolation only** — shared kernel. Kernel exploit = escape. Production: gVisor (user-space kernel) ya Firecracker microVMs.
2. **No authentication** — `X-User-Id` trust par. Production: JWT/OAuth, per-user quotas.
3. **Rate limit in-memory per process** — multi-node mein Redis token bucket.
4. **Polling queue** (200 ms) — high scale par `LISTEN/NOTIFY` wake-up ya broker.
5. **Testcases Postgres mein** — KB–MB theek, GB nahi. Production: object storage (S3) + cache on judge nodes.
6. **Ek machine ke numbers** — Docker Desktop/WSL2; native Linux alag.
7. **Analysers generator ki distribution tak simit** — worst case jo generator nahi banata, woh nahi dikhega. "No counterexample" = evidence, not proof.
8. **Language constraints** — Java class `Main`; C# Mono (C# 7); Go/Rust single file, stdlib only.
9. **Feature E (code similarity) nahi banaya.**
10. **Interactive problems, subtasks/partial scoring nahi.**

## Agar aur time hota (future work)

- gVisor runtime (`--runtime=runsc`) aur ablation mein uski row.
- Judge nodes ko alag machines par, CPU pinning, SMT off (contention finding ka fix).
- Plagiarism detection (winnowing / MOSS-style fingerprints).
- Complexity analyser ke liye adversarial generators (sorted, all-equal, worst-case patterns).
- Memory complexity (RSS vs n) bhi fit karna.
- Prometheus exporter + Grafana (abhi JSON `/metrics`).
