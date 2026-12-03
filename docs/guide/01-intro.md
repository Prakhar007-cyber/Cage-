# Chapter 1 — Is Guide ko Kaise Padhein

Yeh guide **Cage** project ko shuru se end tak samjhaati hai — bilkul Hinglish mein, jaise ek senior dost aapko project baith ke samjha raha ho. Iska goal simple hai: interview mein koi bhi aapse is project ke baare mein kuch bhi puche — "yeh kya karta hai?", "yeh line kyun likhi?", "Redis kyun nahi use kiya?", "agar worker crash ho jaye toh?" — aapke paas confident, honest aur detailed jawab ho.

## Guide ka structure

Guide ko 5 hisson mein socho:

1. **Big picture (Chapter 1–5):** Cage kya hai, kaunsi problem solve karta hai, LeetCode / Codeforces / Judge0 se kya alag hai, tech stack kyun chuna, aur ek submission ki poori journey.
2. **Linux aur Docker ki zaroori basics (Chapter 6):** namespaces, cgroups, seccomp, capabilities, rlimits, signals, `wait4`. Inke bina sandbox samajh nahi aayega, isliye pehle yeh.
3. **Code ka deep dive (Chapter 7–20):** har folder, har file ka purpose, aur har important code block line-by-line. Code yahan **asli project se automatically** liya gaya hai (line numbers ke saath), toh jo aap PDF mein dekhoge wahi aapke repo mein hai.
4. **Kahaniyan, numbers aur limitations (Chapter 21–23):** measured results, bugs jo mile aur kaise fix hue, limitations.
5. **Interview preparation (Chapter 24–27):** 100+ interview questions with answers, 5-minute demo script, resume lines aur last-minute revision sheet.

## Padhne ka tareeka

- Agar interview kal hai: Chapter 2, 3, 5, 21, 22, 24, 25 aur 27 padho. Yeh "fast track" hai.
- Agar ek hafta hai: poori guide ek baar padho, phir har chapter ke code blocks ko apne editor mein khol ke match karo.
- Har code block ke upar file ka naam aur line range likhi hai, jaise `src/sandbox/hardening.ts : lines 27–39`. VS Code mein `Ctrl+P` daba ke file kholo aur `Ctrl+G` se line par jao.

> **Ek zaroori baat:** Is guide mein jitne bhi numbers hain (41/41, 36% → 5%, 611 → 395 ms, etc.) sab **asli measurement** hain jo project ke `docs/` folder mein generated files mein record hain. Interview mein koi bhi number bolo toh yaad rakho ki woh kahan se aaya — "yeh `docs/stability-7.md` mein hai, 200 judgings per mode." Yeh honesty hi is project ki sabse badi taakat hai.

## Kuch shabd jo baar-baar aayenge (Glossary)

| Term | Matlab (simple Hinglish mein) |
|---|---|
| **Online judge** | Ek system jo user ka code leta hai, use hidden test inputs par chalata hai, aur batata hai sahi hai ya galat (jaise Codeforces, LeetCode). |
| **Submission** | User ne jo code bheja: language + source code + problem id. |
| **Verdict** | Judge ka faisla: AC, WA, TLE, MLE, RE, CE, OLE, IE. |
| **AC** | Accepted — sab tests pass. |
| **WA** | Wrong Answer — program chala par output galat. |
| **TLE** | Time Limit Exceeded — bahut zyada CPU time liya. |
| **MLE** | Memory Limit Exceeded — bahut zyada memory li. |
| **RE** | Runtime Error — crash hua (segfault, exception, non-zero exit). |
| **CE** | Compilation Error — code compile hi nahi hua. |
| **OLE** | Output Limit Exceeded — itna output print kiya ki limit cross ho gayi. |
| **IE** | Internal Error — judge ki apni galti, user ki nahi. |
| **Sandbox** | Ek band kamra jisme untrusted code chalta hai taaki woh host machine ko nuksaan na pahunchaye. |
| **Container** | Docker ka isolated process environment. Cage mein har submission ka apna fresh container hota hai. |
| **Hardening** | Sandbox ko mazboot banane wali settings (network off, read-only disk, seccomp, etc.). |
| **Supervisor** | `supervisor.py` — container ke andar chalne wala chhota trusted Python program jo user ka code chalata aur measure karta hai. |
| **Worker** | Background loop jo queue se kaam (task) uthata hai aur judge karta hai. |
| **Queue** | Kaam ki line. Cage mein yeh Postgres ki ek table (`tasks`) hai. |
| **Lease** | "Yeh kaam abhi mere paas hai, X seconds tak" — ek temporary ownership. |
| **Fencing token** | Ek number (`attempts`) jo ensure karta hai ki purana/zombie worker galti se result na likh de. |
| **Reaper** | Jo expired leases dhoondh ke tasks wapas queue mein daalta hai. |
| **Janitor** | Jo orphan (bina maalik ke) containers dhoondh ke delete karta hai. |
| **Warm pool** | Pehle se start kiye hue containers, taaki submission aate hi container ready ho. |
| **Ablation** | Ek-ek security setting hata ke dekhna ki kaunsa attack ab escape karta hai — isse har setting ki zaroorat "prove" hoti hai. |
| **Generator** | Problem setter ka program jo `n maxv seed` lekar ek valid random input banata hai. |
| **Reference solution** | Problem setter ka trusted sahi solution. |
| **Idempotency key** | Ek unique key jo client bhejta hai taaki same request dobara aaye toh duplicate submission na bane. |
| **SSE** | Server-Sent Events — server se browser tak live updates ka simple HTTP stream. |

# Chapter 2 — Cage Kya Hai? (Simple Kahani)

## Ek line mein

**Cage ek sandboxed code-execution aur judging engine hai** — yaani woh "engine" jo LeetCode ya Codeforces jaisi websites ke peeche chalta hai: user ka code leta hai, use ek bahut mazboot band kamre (sandbox) mein 7 languages (C++17, Python, JavaScript, Java, Go, C#, Rust) mein se kisi mein chalata hai, time aur memory naapta hai, output check karta hai, aur verdict deta hai.

## Thoda detail mein — ek kahani

Socho aap ek coding contest platform bana rahe ho. Hazaaron log code bhejenge. Ab problem yeh hai:

1. **Code untrusted hai.** Koi bhi kuch bhi bhej sakta hai: `fork()` bomb jo machine ko hang kar de, 10 GB memory allocate karne wala program, `/etc/shadow` padhne ki koshish, internet se data bhejne ki koshish, Docker socket se poori machine kabze mein lene ki koshish, ya judge ko hi "Accepted" ka fake result bhej dena.
2. **Verdict fair hona chahiye.** Agar same code do baar bhejo aur ek baar AC aaye aur ek baar TLE, toh contest unfair hai. Machine par doosre programs chal rahe hon toh bhi verdict nahi badalna chahiye.
3. **System crash-proof hona chahiye.** Agar judging ke beech mein worker process mar jaye, ya container gayab ho jaye, toh submission na toh kho jaana chahiye, na hi uska verdict do baar likha jaana chahiye.
4. **User ko samajh aana chahiye ki kya galat hua.** Sirf "RE on test 3" bolna kaafi nahi.

Cage in chaaron problems ko solve karta hai — aur sabse important baat: **har claim ko measure karke prove karta hai.** Sirf "humara sandbox secure hai" bolna aasaan hai. Cage ke paas 41 asli attack programs hain jo har baar chalaye ja sakte hain, aur ek "ablation matrix" hai jo dikhata hai ki kaunsi security setting kaunsa attack rokti hai.

## Cage kya-kya karta hai (feature list)

| # | Feature | Ek line mein |
|---|---|---|
| Core | Judging engine | 7 languages, 8 verdicts, batches mein tests, early stop, custom checkers |
| Core | Postgres queue | `FOR UPDATE SKIP LOCKED`, lease + heartbeat, fencing token, reaper, dead-letter |
| Core | REST API | Problems, submissions (idempotent), contests, ICPC leaderboard (live SSE), metrics |
| **A** | Attack suite + ablation | 41 attacks, sab contained; 11 settings mein se 9 "proven necessary" |
| **B** | Stable, fair verdicts | CPU-time judging, borderline re-run (median of 3), machine calibration; flip rate 36% → 5% |
| **C** | Warm single-use pool | Pehle se ready containers, par har container sirf **ek** baar use; 611 → 395 ms p50 |
| **D** | Verdict explainer | Har test ka plain-English explanation: signal ka matlab, limit vs measurement, first differing line |
| **F** | Complexity analyser | Accepted code bhi agar O(n²) hai toh pakad leta hai; max n par time project karta hai |
| **G** | Counterexample finder | Accepted-but-wrong code ke liye sabse chhota failing input dhoondhta hai |
| Extra | 200-problem bank | 200 verified problems (114 easy, 71 medium, 15 hard) with editorials |
| Extra | Web dashboard | Live system, Problems, Run code, Attack lab, Proof, Leaderboard tabs |

(Feature E — code similarity / plagiarism detection — jaan-boojh ke nahi banaya; isko honestly "not built" bolna hai.)

## Ek submission ka safar — sabse simple version

```text
User code bhejta hai (POST /submissions)
   -> API check karta hai (Zod validation, rate limit, idempotency key)
   -> Postgres mein ek hi transaction mein: submissions row + tasks row
Worker task uthata hai (SKIP LOCKED, lease 30 s)
   -> Ek fresh hardened Docker container leta hai (warm pool se)
   -> Code compile karta hai (768 MB, 15 s CPU)
   -> Memory ko problem ki limit tak chhota karta hai (docker update)
   -> Tests 5-5 ke batch mein chalata hai (docker exec -> supervisor.py)
   -> supervisor CPU time (wait4), memory, signals, output naapta hai
   -> verdict classify, borderline case mein 3 baar chala ke median
   -> checker output compare karta hai
   -> fenced finalize: results + verdict + NOTIFY ek transaction mein
   -> container destroy (kabhi reuse nahi)
Leaderboard SSE se live update hota hai
```

Is poore flow ko hum Chapter 5 mein detail mein, aur Chapter 8 se 20 tak code ke saath dekhenge.

## Cage kya NAHI hai (honest rehna zaroori hai)

- Yeh **Judge0 ya DMOJ ka replacement nahi hai.** Woh mature, battle-tested systems hain. Cage ek from-scratch learning project hai.
- Isme **authentication nahi** hai. User `X-User-Id` header se apni pehchaan batata hai.
- Yeh **kernel exploits** se nahi bachata. Docker container kernel share karte hain; agar kernel mein bug hai toh container escape ho sakta hai. Production mein gVisor ya Firecracker jaise extra layer lagate.
- Saare numbers **ek Windows laptop (Docker Desktop / WSL2)** par measure hue hain. Native Linux par alag honge.

Interview mein yeh limitations khud se bolna aapko **zyada** credible banata hai, kam nahi.

# Chapter 3 — Kaunsi Problem Solve Karta Hai, aur LeetCode / Codeforces / Judge0 se Kya Alag Hai

Yeh sabse important chapter hai, kyunki interviewer ka pehla sawaal yahi hoga: *"Yeh toh LeetCode ka clone hai, isme naya kya hai?"*

## Pehle maan lo: core idea naya nahi hai

Online judges 20+ saal se hain: UVa, SPOJ, Codeforces, LeetCode, Judge0, DMOJ, Kattis, aur IOI mein use hone wala `isolate`. Sab mein yahi hota hai — code chalao, time/memory naapo, output compare karo. Agar aap bologe "maine ek naya idea banaya hai", interviewer turant pakad lega.

**Sahi jawab yeh hai:** "Execution core (sandbox, queue, verdict) zaroori plumbing hai jo maine from scratch banaya taaki samajh aaye ki andar kya hota hai. Mera actual contribution do cheezein hain: (1) sandbox ke security aur fairness claims ko **checkable aur measurable** banana, aur (2) **verdict ke aage jaana** — complexity analyser aur counterexample finder."

## Problem 1: "Humara sandbox secure hai" — par proof kya hai?

Zyaadatar judges ek documented configuration dete hain (cgroups, namespaces, seccomp) aur apne internal tests. Ek user ya reviewer ke paas yeh check karne ka koi tareeka nahi hota ki har setting sach mein zaroori hai ya nahi.

**Cage ka solution (Feature A):**

- **41 attack programs** (C++, Python, JavaScript mein) — fork bomb, memory bomb, network access, `/etc/shadow` padhna, `ptrace`, `mount`, Docker socket, fake result forge karna, detached child se CPU chori, etc. Har attack khud print karta hai `CAGE_ESCAPED: ...` agar woh safal hua, ya `BLOCKED: ...` agar roka gaya.
- `cage attack` — sab 41 chalata hai, ek scorecard deta hai, aur har attack ke baad check karta hai ki host healthy hai. CI ke liye exit code non-zero agar koi attack escape kare.
- `cage ablate` — **ek-ek setting kamzor karke** (baaki sab on rakhke) poora suite dobara chalata hai. Agar setting X hatane se attack Y escape kar jaata hai, toh X "proven necessary" hai.

Result: **41/41 contained**, aur **11 mein se 9 settings proven necessary.** Do settings (`cap-drop` aur `no-new-privileges`) ke liye koi single-flag proof nahi mila — aur yeh honestly report kiya gaya: "defence in depth", yaani doosri layers bhi wahi attack rok deti hain.

**Bonus:** Ablation ne mere apne seccomp profile ke **2 asli bugs** pakde (missing `capset`, aur naye mount API par SIGSYS jo runc ka exec path tod raha tha). Yeh ek zabardast interview story hai — tool ne apne banane wale ki galti pakdi.

## Problem 2: Verdict "flip" hota hai — same code, alag verdict

Agar ek program limit ke bilkul paas hai (jaise 1000 ms limit aur program 980 ms leta hai), toh machine ke noise se kabhi AC aayega kabhi TLE. Yeh contest mein bahut unfair hai.

**Cage ka solution (Feature B):**

- **Wall time ki jagah CPU time** se judge karna (`wait4` se user + system CPU). Agar koi doosra process CPU le raha hai, toh wall time badhta hai par aapka CPU time nahi.
- **Borderline re-run:** agar CPU time limit ke 70%–130% band mein hai, toh test 3 baar chalao aur **median** lo.
- **Machine calibration** (`cage calibrate`): har machine ki speed naap ke ek multiplier banao, taaki slow machine par limit proportionally badh jaye.
- **Measurement:** `cage stability` ek near-limit submission ko 200 baar judge karta hai. Flip rate **36.0% (72/200) bina re-run → 5.0% (10/200) median-of-3 ke saath.**

Aur ek honest finding: 4 parallel judgings par **CPU time bhi ~57% inflate** hua (SMT/cache contention). Yaani "CPU time noise-proof hai" ek myth hai — yeh measure karke pata chala.

## Problem 3: Speed vs isolation ka trade-off

Container start karna slow hai (~600 ms). Bahut se systems containers reuse karte hain — fast hai par ek submission ka kachra (files, background processes) agle mein leak ho sakta hai.

**Cage ka solution (Feature C):** Warm pool — containers pehle se start, poori hardening ke saath, par **har container sirf ek submission** ke liye. Use ke baad destroy, aur background mein naya ban jata hai. Result: p50 first-result latency **611 ms → 395 ms**, bina isolation tode.

## Problem 4: "Runtime Error on test 3" — par kyun?

**Cage ka solution (Feature D):** Plain-English explainer. Jaise: *"Runtime error: SIGSEGV (segmentation fault): the program accessed memory it does not own. Typical causes: out-of-bounds array index, null pointer, or very deep recursion."* Ya TLE mein: *"CPU 40 ms, wall 3000 ms — program wait kar raha tha, compute nahi; shayad input ka intezaar kar raha hai."* WA mein first differing line dikhata hai.

## Problem 5 (sabse bada differentiator): Hidden tests kamzor hote hain

Yeh woh point hai jo "clone" wale sawaal ka sabse strong jawab hai.

Ek verdict sirf itna batata hai: *"tumhara program **in** hidden tests par pass hua."* Lekin hidden tests insaan likhte hain, aur aksar problem ke constraints se kamzor hote hain. Do classic cases:

1. **Accepted, par O(n²):** Problem kehta hai n ≤ 200,000. Hidden tests mein sabse bada n = 2,000 hai. Aapka O(n²) solution pass ho gaya. Asli max input par woh ~115 seconds lega. LeetCode / Codeforces aapko yeh **kabhi nahi batayenge.**
2. **Accepted, par galat:** Kadane's algorithm `best = 0` se shuru kiya. Saare hidden tests mein kam se kam ek positive number hai, toh pass. Par input `[-1]` par galat answer (`0` instead of `-1`). Judge sirf "AC" bolega.

**Cage ka solution:**

- **Feature F — Complexity analyser:** Problem ka generator doubling sizes (n = maxN/2^14 ... maxN) par inputs banata hai. Aapka program aur reference dono har size par 3 baar chalte hain, judge ke hi CPU clock par. Phir `t = c + b·f(n)` fit hota hai (log n, n, n log n, n², n³) — **weighted least squares on relative error**. Output: *"Your program grows like O(n²) (time ×4.2 per doubling); the reference grows like O(n) – O(n log n). Projected at n = 200,000: ~115.8 s."* Aur agar data se pakka nahi keh sakte, toh **band** batata hai ("O(n) – O(n log n)") ya "too fast to measure" — kabhi jhootha confident nahi.
- **Feature G — Counterexample finder:** Aapka program aur reference generated inputs par chalte hain, chhote se bade. Pehla failure milte hi **shrink** karta hai — pehle n kam karo, phir value range kam karo — generator ke parameter space mein, taaki har input valid rahe. Output: *"Your program gives a wrong answer on n = 1 with values within ±1: '1 / -1'. Expected '-1', got '0'."*

**Measured accuracy:** Complexity — 12 known programs mein 11/12 sahi band mein, **0 galat**, 1 honestly declined. Counterexample — **6/6 bugs mile, 0 false alarms** 2 sahi programs par, 5/6 baar sabse chhota possible input.

**Kya yeh idea bilkul naya hai?** Nahi — aur yeh bhi honestly bolna hai. Timing se complexity estimate karna research tools mein hai, aur brute-force ke against stress testing competitive programmers ki standard technique hai. **Cage ka addition:** dono ko **automatically, hardened judge ke andar, judge ke hi CPU clock par**, stated uncertainty ke saath, aur **known-answer programs par measured accuracy** ke saath karna. Aur security bhi socha: counterexample search **running contest ke dauraan refuse** hota hai, warna woh ek "answer oracle" ban jayega.

## Comparison table (interview ke liye yaad rakho)

| Point | LeetCode / Codeforces (typical) | Judge0 / DMOJ / isolate (typical) | Cage |
|---|---|---|---|
| Kaun use karta hai | End users, contestants | Developers jo judge embed karte hain | Learning + proof project |
| Sandbox claims | Internal, publicly verifiable nahi | Documented config | 41 attacks + ablation matrix, koi bhi re-run kar sakta hai |
| Verdict stability | CPU limits, manual rejudge | CPU limits | Median-of-3 borderline re-run + **measured** flip rate |
| Container reuse | Unknown / reuse common | Boxes reuse hote hain | Warm pool, par **single-use** |
| Explanation | Verdict + time + memory | Raw status + stderr | Plain-English per test, signals translated |
| Complexity feedback | Runtime percentile (LeetCode) | Nahi | Growth class + band + projection at max n |
| Counterexample | "WA on test 7" (hidden) | Nahi | Sabse chhota failing input, shrunk |
| Scale | Lakhon users | Production grade | Ek laptop; honest limits documented |

## Interviewer ko 30-second answer

> "Haan, online judges ek solved problem hain, aur maine core khud banaya taaki andar ka har hissa samajh sakun — sandbox, queue, fencing. Par do cheezein mere apne hain. Pehli: maine sandbox ke claims ko **prove** kiya — 41 attacks aur ek ablation matrix jo dikhata hai ki 11 mein se 9 settings sach mein zaroori hain, aur isne mere apne seccomp profile ke 2 bugs pakde. Doosri: maine **verdict ke aage** gaya — ek complexity analyser jo accepted-but-O(n²) code pakadta hai aur max n par time project karta hai, aur ek counterexample finder jo accepted-but-wrong code ka sabse chhota failing input deta hai. Dono ki accuracy maine known-answer programs par measure ki: 11/12 aur 6/6, zero wrong."
