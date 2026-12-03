# Chapter 8 — Sandbox Layer: hardening.ts, docker.ts, protocol.ts, sandbox.ts

Yeh project ka dil hai. Agar interviewer sirf ek file ke baare mein puche, toh woh `hardening.ts` hogi. FILES.md bhi yahi reading order suggest karta hai: `hardening.ts → supervisor.py → sandbox.ts → judge.ts → tasks.ts → ablation.ts`.

## 8.1 `src/sandbox/hardening.ts` — security model as data

### Idea: security ko "data" banao, code nahi

Zyaadatar projects mein docker flags ek lambi string mein hardcode hote hain. Cage mein security model ek **TypeScript object** hai (`Hardening`), aur ek **pure function** (`buildRunArgs`) usse argv banata hai. Iske do fayde:

1. **Unit testable:** test mein `buildRunArgs(HARDENED, spec)` call karo aur assert karo ki `--cap-drop ALL` present hai. Docker ki zaroorat nahi.
2. **Ablation possible:** `{...HARDENED, readOnlyRoot: false}` — exactly ek field badlo, baaki sab same. Isi se `cage ablate` kaam karta hai.

@@code src/sandbox/hardening.ts 10-39

**Line-by-line:**

- **Line 12 `network`:** `none` matlab container mein sirf loopback interface; koi bahar ka network nahi. `internal` sirf ablation mein use hota hai — ek Docker network jiska bahar koi route nahi.
- **Line 13 `readOnlyRoot`:** image ka filesystem read-only. Sirf `/work` (tmpfs) writable.
- **Line 14 `capDropAll`:** saari Linux capabilities hatao.
- **Line 15 `seccomp`:** `'cage'` (humara strict profile) ya `'docker-default'` (ablation mein).
- **Line 16 `pidsLimit: 64`:** container mein max 64 processes/threads — fork bomb ka main ilaaj.
- **Line 18 `memoryCeilingMb: null`:** `null` matlab problem ki limit use karo. Ablation mein ek fixed ceiling (1024 MB).
- **Line 20 `swapMb: 0`:** swap band. Memory hog turant OOM-kill hoga, disk thrash nahi karega.
- **Line 21 `tmpfsMb: 64`:** `/work` ka size 64 MB.
- **Line 22 `ulimits`:** fsize 16 MB (ek file max), nofile 64 (open files), nproc 256 (per-uid processes).
- **Line 23–24:** non-root user, aur `no-new-privileges` (setuid binaries se root nahi ban sakte).

### Safety ceilings aur ablations

@@code src/sandbox/hardening.ts 41-75

**Sabse important design point (line 41–44 ka comment):** Jab ablation ek limit ko "kamzor" karta hai, woh use **hatata nahi**, balki ek bada par **finite** ceiling lagata hai. Jaise `pidsLimit` 64 se 1024 ho jata hai, unlimited nahi. Kyun? Kyunki ablation mein attack sach mein "succeed" kar sakta hai — aur hum nahi chahte ki fork bomb ab host machine ko hang kar de. Yeh original spec ka rule tha: *"If a test could affect the host, add a hard ceiling and a timeout first."*

`ABLATIONS` ek map hai: setting ka naam → ek function jo `Hardening` leta hai aur **sirf ek field** badal ke naya object deta hai (spread operator `...h`). `as const` aur `keyof typeof ABLATIONS` se `AblationName` type banta hai — typo compile time par pakda jayega.

### Random uid — ek subtle bug ka fix

@@code src/sandbox/hardening.ts 87-106

**Line 87–88 ka comment bahut important hai:** `RLIMIT_NPROC` **per uid, kernel-wide** count hota hai — container ke andar nahi! Agar saare containers uid 1000 se chalte, toh ek container ka fork bomb doosre container ke programs ka `fork()` fail kar deta (kyunki same uid ka count bhar gaya). Isliye har container ko 20,000–60,000 ke beech ek random uid milta hai. Cost: image mein files world-readable honi chahiye.

**`memoryArgs` (line 101–106):** `--memory-swap` ka matlab hai memory + swap ka total. Agar `--memory-swap` = `--memory` toh swap zero. Yeh trick bahut log nahi jaante — interview mein bolne layak.

### `buildRunArgs` — har flag ka comment

@@code src/sandbox/hardening.ts 108-152

**Line-by-line:**

- **110:** `run -d` (detached), random naam, hostname `sandbox`, `--log-driver none` (container logs disk par nahi jayenge — warna output flood attack host disk bhar deta).
- **111:** Labels: `cage=1`, `cage.instance`, `cage.role`, `cage.task`, `cage.expires` — janitor inhi se orphans pehchanta hai.
- **114:** `--network none`.
- **117:** `--read-only`.
- **119–122:** `/work` tmpfs: `rw,exec` (compiled binary chalana hai), `nosuid,nodev` (setuid files aur device files kaam nahi karenge), `size=64m`, owner = sandbox uid, `mode=0700`.
- **123:** `--shm-size 16m --ipc private` — shared memory chhoti aur private.
- **125:** `--cap-drop ALL`.
- **127:** `no-new-privileges`.
- **129:** custom seccomp profile.
- **131:** `--pids-limit`.
- **132:** memory + swap.
- **133:** `--cpus 1` — multi-threaded program ko ek CPU se zyada nahi milega (8 threads ka attack bhi ek CPU par hi).
- **135:** `--user uid:uid`.
- **138–141:** ulimits; `core=0` taaki crash par memory dump disk par na jaye.
- **142:** image aur command (`python3 /cage/supervisor.py idle`).

**`buildExecArgs` (line 150–152):** `docker exec -i <id> python3 /cage/supervisor.py run` — `-i` se stdin open rehta hai jisme hum JSON request bhejte hain. Dhyan do: user ka code kabhi command line par nahi jata — sirf stdin JSON mein, base64 encoded.

## 8.2 `src/sandbox/docker.ts` — Docker CLI ka ekmaatra darwaza

@@code src/sandbox/docker.ts 25-76

**Kya ho raha hai:**

- **Line 30:** `spawn('docker', args, ...)` — **shell nahi**. Agar `args` mein `; rm -rf /` bhi ho, toh woh ek literal argument hai, command nahi. Yeh shell injection ka poora class khatam kar deta hai.
- **Line 38–46:** stdout streaming with **hard cap**. Agar output `maxBytes` (default 1 MB) se zyada ho, process ko SIGKILL aur `truncated = true`. Hum kabhi unbounded data memory mein nahi rakhte — warna output flood attack Node process ki memory bhar deta.
- **Line 47–52:** stderr sirf 64 KB tak.
- **Line 53–56:** timeout; default 60 s. Fire hua toh SIGKILL aur `timedOut = true`.
- **Line 58–61:** `error` event (jaise docker binary hi nahi mila) → `code: -1`.
- **Line 73:** `stdin.on('error', ...)` — agar process saara input padhne se pehle exit kar jaye toh EPIPE error crash na kare.
- **Line 74:** input stdin par likho aur band karo.

Function kabhi reject nahi karta — hamesha ek `DockerResult` resolve karta hai. Caller decide karta hai ki failure ka kya karna hai. `dockerOk()` convenience wrapper hai jo non-zero par throw karta hai.

## 8.3 `src/sandbox/protocol.ts` — host aur supervisor ka contract

Host ek JSON request stdin par bhejta hai; supervisor ek line print karta hai: `CAGE-RESULT:<nonce>:<json>`.

@@code src/sandbox/protocol.ts 45-71

**Nonce kyun? (line 45–47):** Har batch ke liye 12 random bytes (24 hex chars). User ka program bhi stdout par kuch bhi print kar sakta hai — jaise `CAGE-RESULT:...:{"results":[{"exit_code":0,...}]}` — fake "Accepted" result. Par usse nonce pata nahi, toh host use ignore karega. (Aur supervisor user ka stdout capture karta hai, apne stdout par seedha nahi jaane deta — double protection.)

**Base64 kyun? (line 49–51):** Source code aur test input mein newlines, quotes, binary bytes ho sakte hain. Base64 se JSON hamesha valid rehta hai.

### `chargedCpuMs` — detached child cheating ka ilaaj

@@code src/sandbox/protocol.ts 73-82

**Attack (`orphan_cpu`):** Program ek child process banata hai, khud turant exit ho jata hai. Child background mein 4 s CPU jalata hai aur answer print karta hai. `wait4` sirf parent ka CPU dekhta hai (~0 ms) — toh bina is fix ke program "fast" lagta!

**Fix:** Supervisor cgroup ka `cpu.stat` bhi padhta hai — poore container ka CPU. Agar cgroup CPU, `wait4` CPU se clearly zyada hai (slack = 100 ms + 5%), toh cgroup figure charge karo. Slack isliye kyunki supervisor ka apna thoda polling overhead bhi cgroup mein count hota hai. Result: `orphan_cpu` attack ab TLE paata hai.

### `parseResponse` — defensive parsing

@@code src/sandbox/protocol.ts 84-116

- **Line 86–88:** sirf woh line jo exact `CAGE-RESULT:<nonce>:` se shuru ho.
- **Line 89–94:** JSON parse fail → `null` (supervisor mar gaya ya garbage).
- **Line 96:** `num()` helper — agar field number nahi hai toh 0. Supervisor trusted hai par defensive rehna achha hai.
- **Line 97:** CPU = user + sys, seconds → ms.
- **Line 104:** `cpuMs` = `chargedCpuMs(...)` — yahin cheating fix apply hota hai.

## 8.4 `src/sandbox/sandbox.ts` — containers ki life

### Typed errors — sabse important design

@@code src/sandbox/sandbox.ts 40-45

Teen alag error classes kyun? Kyunki **kaun zimmedar hai** uspar action depend karta hai:

| Error | Matlab | Action |
|---|---|---|
| `InfraError` | Docker ya container fail — user ki galti nahi | Task retry (backoff), 3 baar ke baad dead-letter |
| `SupervisorLostError` | Container zinda hai par supervisor bina result ke mar gaya → user program ne use maara (`kill(-1)`) | Verdict **RE**, retry nahi |
| `HostTimeoutError` | Host ka backstop timeout — supervisor freeze (SIGSTOP) | Verdict **TLE** |

Agar yeh distinction na hota, toh ek malicious user `kill_all` attack se baar-baar infra retries trigger kar sakta tha (queue ko jam karna).

### `startContainer`

@@code src/sandbox/sandbox.ts 55-90

- **Line 59:** expiry = abhi + lifetime (default 300 s). Janitor isse dekhta hai.
- **Line 66:** container ka main process `supervisor.py idle` — sirf zombies reap karta hai.
- **Line 67–73:** labels.
- **Line 76–78:** fail hua toh naam se `rm -f` (aadha bana container na chhoot jaye) aur `InfraError`.

### `execBatch` — ek batch chalana

@@code src/sandbox/sandbox.ts 97-125

- **Line 101–105:** saare runs ke wall limits ka sum aur output limits ka sum.
- **Line 107:** host backstop timeout = wall sum + 10 s. Normally supervisor khud wall limit enforce karta hai; yeh sirf tab fire hota hai jab supervisor hi freeze ho.
- **Line 111:** `maxBytes` = output sum × 1.4 (base64 overhead ~1.33) + 256 KB.
- **Line 113–116:** timeout hua → poora container `docker kill`, `HostTimeoutError`.
- **Line 117–118:** valid result mila → return.
- **Line 119–123:** result nahi mila aur container bhi nahi chal raha → `InfraError` (Docker ki problem).
- **Line 124:** container chal raha hai par result nahi → `SupervisorLostError` (user ne supervisor maara).

### `setMemory` aur `SandboxProvider`

@@code src/sandbox/sandbox.ts 127-149

**`setMemory`:** `docker update --memory X --memory-swap X container`. Compile ke liye 768 MB chahiye, par program ko exactly uski limit. ~80 ms lagta hai. Same value ho toh skip.

**`SandboxProvider` interface:** `acquire()` aur `release()`. `judge()` ko farak nahi padta ki container cold start hua ya warm pool se aaya. `coldProvider` simple hai: acquire = start, release = destroy. `WarmPool` bhi yahi interface implement karta hai. Yeh **Strategy pattern** / dependency injection hai — tests aur attacks cold provider use karte hain, dev server warm pool.

# Chapter 9 — `images/supervisor.py`: Container ke Andar ka Chowkidaar

Yeh container ke andar ka **ekmaatra trusted code** hai. User ka program isi ke child process ke roop mein chalta hai. Isko samajhna matlab judging ki fairness aur security samajhna.

## Do modes

@@code images/supervisor.py 1-15

- **idle mode:** container ka PID 1. Kuch nahi karta, bas zombies reap karta hai aur SIGTERM ignore karta hai.
- **run mode:** har batch ke liye `docker exec` se start hota hai. JSON padhta hai, files likhta hai, har command limits ke saath chalata hai, measure karta hai, ek result line print karta hai.

**Host par kyun nahi naapte? (line 12–14):** `docker exec` ka host-side time Docker ki apni latency (50–200 ms) include karta hai. `os.wait4` kernel ki accounting deta hai — exactly user process ka.

## Non-dumpable — forged result attack ka ilaaj

@@code images/supervisor.py 31-56

**Line 31–38 — `make_non_dumpable`:** `prctl(PR_SET_DUMPABLE=4, 0)`. User ka program **same uid** se chalta hai jaise supervisor. Normally same uid wala process doosre ke `/proc/<pid>/fd/1` (stdout) ko open karke likh sakta hai, ya `ptrace` kar sakta hai. Attack `forge_result` exactly yahi try karta hai: supervisor ke stdout par fake `CAGE-RESULT` "Accepted" likhna. Non-dumpable hone se `/proc/<pid>/*` root ka owned ho jata hai aur ptrace / `process_vm_readv` block. (Aur nonce bhi user ko pata nahi.) Yeh do layers hain.

**Line 41–56 — idle:** SIGTERM aur SIGINT ignore — taaki user program container ka PID 1 band karke container gira na sake (jo infra retry trigger karta). SIGCHLD handler zombies reap karta hai (`waitpid(-1, WNOHANG)` loop). `signal.pause()` — CPU use kiye bina wait.

## cgroup readers

@@code images/supervisor.py 58-83

- **`read_oom_kills`:** `/sys/fs/cgroup/memory.events` mein `oom_kill` count. Run se pehle aur baad compare — badha toh OOM kill hua → MLE.
- **`read_cgroup_cpu_s`:** `cpu.stat` ka `usage_usec` — poore container ka CPU (detached children samet).

## Limits lagana — `preexec_fn`

@@code images/supervisor.py 86-119

- **Line 88 `os.setsid()`:** child apne naye process group / session ka leader banta hai. Ab `killpg` se poora group (child + uske children) ek saath maar sakte hain.
- **Line 89–91 `RLIMIT_CPU`:** soft = ceil(cpu_kill), hard = soft + 1. Soft par SIGXCPU, hard par SIGKILL. (cpu_kill limit × 1.3 + 0.2 s hota hai — borderline measure karne ke liye.)
- **Line 92:** core dumps band.
- **Line 93–96:** stack 64 MB (deep recursion wale valid solutions ke liye; Docker ulimits ki hard limit ke andar).
- **Line 101–107 `kill_everything_else`:** `kill(-1, SIGKILL)` — har woh process jise hum signal kar sakte hain, PID 1 aur khud ko chhod ke. Har run ke baad background daemons saaf.

## `run_one` — ek program chalana (core loop)

@@code images/supervisor.py 122-186

**Detail mein:**

- **Line 127:** env minimal — sirf PATH, HOME, TMPDIR, LANG. Host ka koi environment variable leak nahi.
- **Line 129–131:** OOM count aur cgroup CPU pehle; `time.monotonic()` start.
- **Line 133–137:** `Popen` with stdin/stdout/stderr pipes, `close_fds=True` (supervisor ke file descriptors inherit nahi), aur `preexec_fn` jo limits lagata hai **child ke andar exec se pehle**.
- **Line 141–142:** stdin ek alag thread se likha jata hai. Kyun? Agar input bada hai aur program padh nahi raha (ya output likh raha hai), toh single thread deadlock ho jata (dono pipes bhare). Daemon thread se yeh avoid hota hai.
- **Line 157–171:** `select` loop (10 ms timeout) stdout/stderr se padhta hai. Har buffer max `cap + 1` bytes — usse zyada memory mein kabhi nahi. Stdout cap cross → `output_exceeded = True` aur poora process group SIGKILL → **OLE**.
- **Line 174–177:** `os.wait4(pid, WNOHANG)` — non-blocking check ki child khatam hua ya nahi; hua toh status aur rusage.
- **Line 178–179:** child khatam aur pipes band → done.
- **Line 180–181:** child khatam par pipe abhi bhi khula (background grandchild ne pipe pakad rakha hai) → wall limit + 0.5 s ke baad ruk jao.
- **Line 182–186:** child ab bhi chal raha aur wall limit cross → `wall_timeout = True`, group kill, blocking `wait4`. **Yeh `sleep_hang` attack pakadta hai** — CPU zero, par wall time khatam.

## Result banana

@@code images/supervisor.py 188-238

- **Line 189–191:** cgroup CPU after, phir `kill_everything_else()` (leftovers saaf), phir OOM count after.
- **Line 192–193:** buffers ko exact cap tak trim.
- **Line 201–202:** exit code ya signal — dono mein se ek.
- **Line 203–204:** `ru_utime`, `ru_stime` — user aur system CPU.
- **Line 206:** cgroup CPU delta.
- **Line 207:** `ru_maxrss` — peak memory (KB).
- **Line 208:** OOM kill hua?
- **Line 216–218 `failed`:** koi bhi failure (spawn error, OLE, wall timeout, OOM, signal, non-zero exit).
- **Line 221–238 `run_mode`:** non-dumpable banao; stdin se JSON; `/work` mein files likho — **file name mein `/` ya shuru mein `.` allowed nahi** (path traversal se bachav, jaise `../../etc/passwd`); har run chalao; `stop_on_failure` ho aur fail hua toh baaki skip; ek line print `CAGE-RESULT:<nonce>:<json>`.

## Interview mein supervisor ke baare mein kya bolein

> "Container ke andar ek chhota Python supervisor hai jo ekmaatra trusted code hai. Woh user program ko `setsid` aur rlimits ke saath child process banata hai, output ko streaming cap ke saath padhta hai taaki output flood memory na bhare, `wait4` se kernel-accurate CPU aur peak RSS leta hai, aur cgroup ke `cpu.stat` aur `memory.events` se detached-child CPU cheating aur OOM kills pakadta hai. Har run ke baad `kill(-1)` se leftovers saaf. Woh khud ko non-dumpable banata hai taaki same-uid program uske stdout par fake result na likh sake, aur result ek random nonce ke saath print hota hai."
