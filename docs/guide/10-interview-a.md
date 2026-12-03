# Chapter 24 — Interview Questions with Answers (Part 1)

Har jawab ko apne shabdon mein bolne ki practice karo. Jawab chhote rakho (30–60 seconds), phir interviewer ke follow-up ka wait karo. Brackets mein file ka naam — agar screen share ho toh wahan khol ke dikhao.

## A. Project overview aur originality

### Q1. Project ko 1 minute mein samjhao.
Cage ek sandboxed code-execution aur judging engine hai — LeetCode/Codeforces ke peeche wala engine. 7 languages mein untrusted code ko hardened Docker containers mein chalata hai, CPU time aur memory kernel-level par naapta hai, aur verdict deta hai. Queue Postgres par hai with leases aur fencing, isliye worker crash par bhi verdict exactly once likha jata hai. Do cheezein mere apne contribution hain: sandbox ke claims ko 41 attacks aur ablation matrix se prove karna, aur verdict ke aage jaana — complexity analyser aur counterexample finder.

### Q2. Yeh toh LeetCode ka clone hai. Tumne naya kya kiya?
Core naya nahi hai, maine khud maana hai (ORIGINALITY.md). Naya yeh hai: (1) security claims **measurable** — ablation se 11 mein se 9 flags proven necessary, aur isne mere apne seccomp profile ke 2 bugs pakde; (2) fairness measurable — flip rate 36% → 5%; (3) Feature F/G — accepted-but-O(n²) aur accepted-but-wrong solutions pakadna, jo koi mainstream judge user ko nahi batata, aur dono ki accuracy known-answer programs par measured (11/12 band mein, 6/6 bugs, 0 wrong).

### Q3. Judge0 ya DMOJ kyun nahi use kiya?
Product banana hota toh wahi use karta. Goal yeh samajhna tha ki andar kya hota hai — sandbox flags, kernel measurement, queue semantics — aur phir un claims ko prove karna. Black box use karke proof possible nahi.

### Q4. Is project mein sabse mushkil part kya tha?
Teen candidates: (1) correct measurement — `wait4` vs cgroup CPU, detached child cheating; (2) exactly-once verdict under crashes — fencing tokens; (3) complexity analyser mein Java JIT ka flat region. Main (2) ya (3) ki kahani sunata hoon depending on role.

### Q5. Agar ise production mein le jaana ho toh kya badlega?
gVisor/Firecracker for kernel isolation, auth, shared rate limiting (Redis), testcases object storage mein, judge nodes alag machines par with CPU pinning, Prometheus metrics, aur queue ko high scale par LISTEN/NOTIFY wake-up ya broker.

## B. Sandbox aur security

### Q6. Sandbox mein kaunsi layers hain?
Network none, read-only root, 64 MB tmpfs `/work` (nosuid, nodev), cap-drop ALL, no-new-privileges, custom seccomp allowlist, pids-limit 64, memory = limit with no swap, `--cpus 1`, random non-root uid, ulimits (fsize 16 MB, nofile 64, nproc 256, core 0), log driver none. Plus application layer: supervisor non-dumpable, nonce, output cap, `kill(-1)` cleanup, host-side timeout. (`hardening.ts`)

### Q7. Fork bomb kaise rukta hai?
Asli defence cgroup `--pids-limit 64` — container mein 64 se zyada processes/threads ban hi nahi sakte. Backstop `RLIMIT_NPROC` per uid; har container ka random uid taaki ek sandbox ka bomb doosre ko affect na kare. Plus CPU limit aur wall limit. Ablation: pids-limit hatane par `pids_probe` 150 processes bana leta hai.

### Q8. Memory bomb aur MLE detection kaise?
cgroup `--memory` = limit + overhead + 32 MB, `--memory-swap` equal (no swap). Cross → kernel OOM killer SIGKILL. Supervisor `memory.events` ka `oom_kill` counter run se pehle/baad compare karta hai. Saath mein peak RSS (`ru_maxrss`) > limit, ya runtime ka OOM message (`std::bad_alloc`, `MemoryError`) → MLE.

### Q9. Swap band kyun kiya?
Swap ke saath memory hog OOM-kill hone ki jagah disk par swap karta, bahut slow, aur baaki sandboxes ko bhi slow kar deta. Ablation: no-swap hatane par `memory_bomb` 600 MB touch kar leta hai.

### Q10. seccomp kya hai aur tumhara profile Docker default se kaise alag hai?
Kernel ka syscall filter. Mera profile allowlist hai (~250 allowed, default EPERM), 41 dangerous syscalls par SIGSYS kill (explainer clearly bol sake), `clone` namespace flags ke saath deny. Docker default `ptrace` allow karta hai; mera nahi — ablation mein seccomp hatane par sirf `ptrace` escape hua.

### Q11. Dangerous syscalls par SIGSYS kyun, EPERM kyun nahi?
SIGSYS se program turant marta hai aur verdict "RE: SIGSYS — forbidden syscall" clear hota hai. EPERM par program confuse ho ke kuch aur kar sakta hai. Exception: naye mount API ke 7 calls par EPERM, kyunki runc unhe probe karta hai aur SIGSYS runc ko maar deta tha.

### Q12. `--cap-drop ALL` ka ablation proof kyun nahi mila?
User non-root hai, toh effective capabilities already zero hain. Cap-drop hatane se kuch nahi badla — non-root layer wahi attacks rok rahi hai. Yeh defence in depth hai; maine fake proof nahi banaya, "no single-flag proof" likha.

### Q13. Agar attacker Docker socket tak pahunch jaye?
Toh poori host machine uski — container bana sakta hai host mount karke. Isliye socket **kabhi** sandbox mein mount nahi hota (spec ka hard rule), aur `docker_socket` attack verify karta hai. `--privileged` bhi kabhi nahi.

### Q14. Network ablation safely kaise kiya?
`--network none` hatane par container ko `docker network create --internal` network par lagaya — bahar koi route nahi. Us par sirf ek locked-down listener container jo PONG deta hai. Toh "escape" bhi sirf listener tak.

### Q15. Supervisor ko user program se kaise bachaya?
Same uid hai, isliye: `PR_SET_DUMPABLE=0` (ptrace aur `/proc/<pid>/fd` writes block), random nonce (fake result line ignore), idle PID 1 SIGTERM ignore karta hai, aur agar user supervisor ko maar de → `SupervisorLostError` → RE; SIGSTOP kare → host timeout → TLE. Infra retry kabhi nahi, taaki attacker queue jam na kar sake.

### Q16. User code shell injection kar sakta hai?
Nahi. Docker CLI `spawn` with argv array — shell involved hi nahi. User source kabhi argv mein nahi jata, sirf stdin JSON mein base64. Supervisor file names mein `/` aur leading `.` reject karta hai.

### Q17. Kya tumhara sandbox kernel exploit se bachata hai?
Nahi, honestly. Containers kernel share karte hain. Seccomp attack surface kam karta hai (bpf, keyctl, userns band — yeh aam CVE sources hain), par guarantee nahi. Production mein gVisor ya microVM.

### Q18. Attack programs host par kabhi chale?
Kabhi nahi — rule tha. Sab `runAttack()` → `judge()` → hardened container. Ablation mein bhi finite safety ceilings (pids 1024, memory 1 GB, ...) aur timeouts.

### Q19. Read-only root kyun zaroori hai jab tmpfs hai?
Writable container layer host disk par hota hai. `disk_fill_layer` attack `/tmp` mein 104 MB likh gaya jab read-only hataya — host disk bharne ka raasta. Read-only + size-capped tmpfs = disk safe.

### Q20. Random uid ka kya fayda?
`RLIMIT_NPROC` kernel-wide per uid count hota hai. Shared uid par ek sandbox ka fork bomb doosre sandbox ke `fork()` fail kar deta — cross-tenant interference.

## C. Judging aur fairness

### Q21. CPU time se judge kyun, wall time se kyun nahi?
Noisy neighbour wall time churata hai, CPU time nahi. Wall sirf backstop (2× limit + 1 s) taaki sleep/blocked programs pakde jayein.

### Q22. CPU time kaise naapte ho?
Container ke andar supervisor `os.wait4` se `ru_utime + ru_stime` — kernel accounting. Host-side `docker exec` timing mein 50–200 ms Docker latency hoti.

### Q23. Detached child cheating kya hai?
Program child bana ke exit; child kaam karta hai. `wait4` usko nahi dekhta. Fix: cgroup `cpu.stat` (poora container) — agar wait4 se 100 ms + 5% zyada, toh cgroup charge. (`protocol.ts: chargedCpuMs`)

### Q24. Multi-threaded program 8 threads se CPU time kaise bachata hai?
Nahi bachata — CPU time saare threads ka sum hai, aur `--cpus 1` se wall par bhi faayda nahi. `threads_cpu` attack → TLE.

### Q25. Borderline re-run explain karo.
CPU time limit ke 70–130% mein → 2 aur runs, median. Kill point limit × 1.3 + 0.2 s taaki borderline value measure ho sake. Result: flip rate 36% → 5%.

### Q26. Median kyun, average kyun nahi?
Timing noise one-sided aur outliers wala hota hai; ek slow sample mean ko kheenchta hai, median ignore karta hai.

### Q27. Machine calibration kaise kaam karta hai?
Fixed-work CPU-bound aur memory-bound probes, median / reference machine time, geometric mean, clamp 0.5–4. Effective limit = problem × language × machine multiplier.

### Q28. Verdict priority order kya hai aur kyun?
IE > OLE > MLE > TLE > RE > OK. Limit todne par process killed/crashed dikhta hai, toh limit verdicts RE se upar. OLE sabse upar kyunki humne khud maara. IE kabhi user par nahi.

### Q29. Interpreted languages ke saath fairness?
Time multiplier (Python ×3, JS/Java/C# ×2) aur memory overhead (runtime baseline, jaise JVM +160 MB) taaki runtime ka apna cost user ke against na gine.

### Q30. Tests batches mein kyun?
Har `docker exec` ~50–100 ms latency; 5 tests per exec se amortise. Early stop supervisor ke andar bhi (runtime failure) aur host par (WA).

### Q31. Custom checker kahan chalta hai?
Apne alag sandbox container mein — problem setter ka code bhi untrusted maana. Exit 0 AC, 1 WA, else IE.

### Q32. Float checker kaise kaam karta hai?
Token-wise; numeric tokens absolute **ya** relative epsilon ke andar equal. Bade numbers ke liye relative zaroori.

### Q33. Compile ke liye zyada memory aur run ke liye kam — kaise?
Container 768 MB se start, compile, phir `docker update --memory` se problem limit par shrink (~80 ms).

### Q34. Explainer kaise decide karta hai ki TLE "waiting" tha?
Agar CPU time limit ke 50% se kam par TLE → wall timeout → program block/sleep kar raha tha. Message: "used little CPU, so it was waiting, not computing."

## D. Queue, database aur reliability

### Q35. Postgres ko queue kyun banaya? Redis kyun nahi?
Atomicity: submission + task ek transaction; verdict + task done + NOTIFY ek transaction. Ek dependency. Throughput Docker-bound hai (~1.5 subs/s), queue bottleneck nahi. Fencing natural. Cost: 200 ms polling.

### Q36. `FOR UPDATE SKIP LOCKED` kya karta hai?
Row lock karta hai, aur jo rows already locked hain unhe skip karke agli uthata hai — workers ek doosre ka wait nahi karte, aur kabhi same task nahi uthate.

### Q37. Lease kya hai aur heartbeat kyun?
Claim par `lease_until = now() + 30 s`. Worker har 10 s renew karta hai. Worker mara → renew band → lease expire → reaper requeue.

### Q38. Fencing token samjhao.
`attempts` har claim par +1. Finalize sirf `WHERE id AND attempts AND worker_id AND state='running'`. Agar worker GC pause mein atka, lease gayi, doosre ne claim kiya (attempts badha), toh purane ka write reject. Lease akela kaafi nahi kyunki process ko pata hi nahi ki lease chali gayi.

### Q39. "Exactly once" kaise prove kiya?
`verdict_writes` column har write par +1; chaos test (60 subs, 15 kills) assert karta hai ki sabka exactly 1. Technically yeh "effectively once" hai — judging ek se zyada baar ho sakti hai, par **verdict write** ek hi baar.

### Q40. Dead-letter queue kyun?
Poison submissions (jo har baar infra fail karwayein) infinite retry se queue jam karte. 3 attempts ke baad `dead` + verdict IE.

### Q41. Retry backoff kaisa hai?
Linear: `available_at = now() + attempts × 2 s`. Claim query `available_at <= now()` check karti hai.

### Q42. Idempotency kaise implement ki?
`Idempotency-Key` header; `UNIQUE (user_id, idempotency_key)`; `INSERT ... ON CONFLICT DO NOTHING RETURNING id`; empty → existing dhoondho, HTTP 200. Concurrent same-key requests mein DB constraint ek hi winner deta hai.

### Q43. Race condition: check-then-insert?
Do requests fast-path check pass kar sakti hain. Isliye check sirf optimisation hai; correctness unique constraint + ON CONFLICT se.

### Q44. Leaderboard live kaise update hota hai across processes?
`finalize` transaction mein `pg_notify`. API ka hub dedicated connection par `LISTEN`. NOTIFY transactional — sirf commit par deliver. 250 ms debounce, phir SSE push.

### Q45. Janitor kya karta hai aur instance label kyun?
Orphan containers hatata hai: expired, exited, ya (sirf apne instance ke) jinka task running nahi. Instance label isliye kyunki ek Docker daemon par do deployments (test + dev) alag DBs ke saath the aur ek doosre ke containers delete kar rahe the.

### Q46. Graceful shutdown?
SIGTERM → server close, workers naya claim band, in-flight finish, pool drain, DB pool end.

### Q47. Agar Postgres hi down ho jaye?
Claims fail (log), workers poll karte rehte; API `/health` 503; submissions 500. Recovery par queue wahin se — state DB mein hai. In-flight finalize fail → task lease expire → requeue.

### Q48. Partial indexes kahan use kiye?
`tasks (available_at, id) WHERE state='queued'` aur `tasks (lease_until) WHERE state='running'` — sirf relevant rows index mein, chhote aur fast.

### Q49. Metrics percentiles kaise nikale?
Last 1000 done tasks par `percentile_cont(0.5/0.99) WITHIN GROUP (ORDER BY ...)`. DB se, isliye multi-process sahi.

### Q50. Back-pressure kaise?
Queue depth ≥ 500 → 503 `queue_full`; per-user token bucket 30/min → 429.
