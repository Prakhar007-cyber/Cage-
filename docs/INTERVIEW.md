# 25 likely interview questions (honest short answers)

**1. Isn't this just Judge0?**
No, and I don't claim it replaces Judge0 or DMOJ; they are mature and far more complete. The
execution engine is the part every judge has. What I focused on is making the security and
fairness claims *checkable*: a 41-program attack suite, an ablation matrix that weakens one
hardening flag at a time to show which attack each flag stops, a measured verdict flip rate, and
an explainer. Those are the parts I can defend in detail.

**2. How do you prevent a fork bomb?**
`--pids-limit 64` on the container's cgroup: once 64 tasks exist, `fork()` returns EAGAIN, so the
bomb just spins until the CPU/wall limit makes it TLE. The ablation proves this flag matters:
with only pids-limit raised (to a 1024 ceiling), `pids_probe` and `zombies` hold 150 processes.
`RLIMIT_NPROC` is only a backstop, because it counts per uid across the whole kernel. That's also
why each container gets a random uid.

**3. Why is Docker not a perfect sandbox?**
Containers share the host kernel. Any kernel bug reachable through an allowed syscall, or a
runc/containerd bug, is a full escape, and side channels are not addressed at all. Seccomp shrinks
the reachable kernel surface but cannot remove it. Production would use gVisor or Firecracker on
dedicated hosts (see `docs/SECURITY.md`).

**4. How do you make timing fair?**
Four things. (a) Judge on CPU time from `wait4` (user + system), not wall time, so a busy
neighbour slows wall time but not CPU time. (b) Wall time is only a backstop for sleeping or blocked
programs. (c) A per-machine multiplier from `cage calibrate`. (d) If CPU time lands within 70–130 % of
the limit, re-run twice and use the median. Measured: on a C++ submission tuned to ~95 % of its limit, judged 200 times each way, the verdict flip rate was 36.0 % (72/200) without borderline re-runs and 5.0 % (10/200) with them (`docs/stability-7.md`). I also measured that 4 parallel judgings inflated CPU time itself by ~57 %, so CPU time is not immune to contention; pinning cores would be the next step.

**5. Why `docker exec` into a pre-started container instead of `docker run` per test?**
Starting a container costs 611 ms p50 on this machine versus 395 ms for a warm one
(1.55× faster). Every testcase batch of a submission goes through `docker exec` into that one
container. Testcases are sent in batches of 5 per exec to spread the exec cost.

**6. Doesn't a warm pool leak state between users?**
It would if containers were reused. Mine are single-use: a pool container serves exactly one
submission and is then destroyed, and a fresh one is started in the background. The pool only
moves the *start* cost off the critical path. Reusing containers would be faster still, but files
in /work, background processes or page cache contents could leak, so I deliberately don't.

**7. Why Postgres as a queue and not Redis/BullMQ?**
One fewer moving part. `FOR UPDATE SKIP LOCKED` lets many workers claim different rows without
blocking each other. Leases handle dead workers, and the verdict commits in the same transaction
as the task state, so there's no dual-write problem. At this scale Postgres is plenty; measured
throughput is in `docs/benchmarks.md`.

**8. What happens if a worker dies mid-judge?**
Its lease (30 s, renewed every 10 s) expires, and the reaper sets the task back to `queued`. Its
container is still running, labelled `cage.task=<id>`, and the janitor removes it because that
task is no longer `running`. Another worker re-judges it. `tests/integration/queue.test.ts`
really SIGKILLs a worker process to check this, and the chaos script does it repeatedly under load.

**9. Could a slow "zombie" worker overwrite the verdict later?**
No. `attempts` is incremented on every claim and acts as a fencing token. `finalize()` only
updates `WHERE id=? AND attempts=? AND worker_id=? AND state='running'`, so a stale worker's write
affects 0 rows and is counted in `stale_completions_rejected`. The `verdict_writes` column lets
tests assert that every verdict was written exactly once.

**10. How do you detect MLE reliably?**
Three signals. (a) The cgroup's `memory.events` `oom_kill` counter increased (the kernel killed it).
(b) `ru_maxrss` from wait4 is above the limit. (c) The runtime reported its own out-of-memory error
(V8 heap abort, `MemoryError`, `bad_alloc`). The container gets the limit plus 32 MB headroom for
the supervisor, and swap is disabled (`--memory-swap = --memory`). The ablation shows that without
the no-swap flag a 600 MB allocation succeeds under a 256 MB limit by swapping.

**11. What's the verdict priority when several things go wrong?**
IE > OLE > MLE > TLE > RE > (checker) WA/AC. A process we kill for breaking a limit always
"crashes" (SIGKILL/SIGXCPU), so the limit is the real cause and outranks RE. The submission's
verdict is the first failing test in order.

**12. How does the output limit work without buffering huge outputs?**
The supervisor reads the pipe in 64 KB chunks and keeps at most limit+1 bytes. As soon as the limit
is crossed it kills the process group, and the verdict is OLE. The host also caps how many bytes it
will read from `docker exec`.

**13. What does your seccomp profile do beyond Docker's default?**
It's an allowlist (default EPERM). 41 dangerous syscalls (ptrace, process_vm_*, mount, unshare, setns, bpf,
keyctl, perf_event_open, kexec, reboot, userfaultfd, ...) kill the process with SIGSYS so the
explainer can say "blocked system call". `clone` is only allowed without namespace flags, and
`clone3`/io_uring return ENOSYS so runtimes fall back. The ablation shows the concrete difference:
with Docker's default profile, `ptrace` of a child succeeds.

**14. Did the ablation ever surprise you?**
Yes. The first run showed that every container failed to *start* when no-new-privileges was off.
The cause: without NNP, runc installs the seccomp filter before dropping capabilities, and my
allowlist was missing `capset`. That was a real bug in my profile, invisible in the normal
configuration. I fixed it and re-ran the whole matrix.

**15. Which flags could you NOT prove necessary?**
`cap-drop` and `no-new-privileges`: weakening either one alone let no attack escape (the other 9 of 11 settings each have at least one escaping attack). I report that honestly. It means another layer (non-root uid, stripped setuid
bits) already stops every attack in my suite, so those flags are defence in depth.

**16. How could a submission cheat on CPU time, and how do you stop it?**
`wait4` only counts processes you wait for. Attack `orphan_cpu` exits immediately and lets a
detached child do the work. The supervisor also reads the cgroup's `cpu.stat`, and if the container
used clearly more CPU than wait4 reports, it charges the cgroup figure. That attack gets TLE.

**17. Can the program forge an "Accepted" result?**
It runs as the same uid as the supervisor, so in principle it could open
`/proc/<supervisor>/fd/1`. The supervisor calls `prctl(PR_SET_DUMPABLE, 0)`, which makes its /proc
entries root-owned and blocks ptrace. On top of that, the host only accepts a result line carrying a
per-request random nonce. Attack `forge_result` checks this.

**18. What if the program SIGSTOPs or kills the supervisor?**
Killing it: the exec ends without a nonce line while the container is still running, so that's RE
(the submission broke its own run). Stopping it: the host's wall-clock backstop fires,
`docker kill`s the container, and the verdict is TLE. Both are in the attack suite.

**19. How is the custom checker isolated?**
It's problem-setter code, but it still runs in its own sandbox container, compiled once per
submission, with `checker input expected output` (exit 0 = AC, 1 = WA, anything else = IE).

**20. How does the live leaderboard work across processes?**
`finalize()` calls `pg_notify('cage_leaderboard', contestId)` inside the verdict transaction, so
only committed verdicts notify. The API process LISTENs on one dedicated connection, debounces for
250 ms, recomputes, and pushes over SSE to subscribers.

**21. How is ICPC penalty computed?**
For each solved problem: minutes from contest start to the first AC, plus 20 per rejected attempt
before it. CE and IE are not penalised. Sorting is solved desc, penalty asc, earlier last AC. It's
a pure function with unit tests.

**22. How do you make submissions idempotent?**
Clients send `Idempotency-Key`. There's a unique index on `(user_id, idempotency_key)` and the insert
uses `ON CONFLICT DO NOTHING`, then reads the existing row. Two concurrent retries produce one
submission; the replay returns 200 with the same id.

**23. How did you verify "exactly once" under failures?**
`npm run chaos` runs worker *processes*, then randomly SIGKILLs them and `docker kill`s sandbox
containers until all submissions are terminal. Result: 60 submissions, 7 worker SIGKILLs and 8 container kills in 93 s; all 60 terminal, every verdict written exactly once (`verdict_writes = 1`), 0 wrong verdicts, 0 dead-lettered, max 2 attempts per task.

**24. What are the biggest limitations?**
No authentication (`X-User-Id` is trusted), in-memory per-process rate limits, testcases stored in
Postgres (fine for small tests, not for 100 MB inputs), Docker-level isolation only, and all numbers
measured on one Docker Desktop laptop.

**25. What would you do next?**
Run the same attack and ablation suite under gVisor (`--runtime=runsc`) to compare containment and
cost, move testcases to object storage with hashes, add real auth, and benchmark on native Linux.

## Features F and G (complexity analyser, counterexample finder)

**"Isn't this just a clone of LeetCode/Codeforces?"** The execution core is standard and I say so.
F and G are not things those judges do: they don't tell you your accepted solution is O(n²), and they
don't hand you the smallest input that breaks it. Both come from one observation: a verdict only covers
the hidden tests, and hidden tests are often weaker than the constraints. I measured how often
the analysers are right on programs with known answers (`docs/analysis-results.md`).

**How do you get a complexity class from timings?** I run sizes on a doubling ladder up to max n, 3 runs
each, median CPU (the same wait4/cgroup clock as judging). For each class f I fit `t = c + b·f(n)` by
least squares on *relative* error, so the 5 ms and 2 s points count equally; `c` absorbs interpreter
start-up. The lowest error wins, and every class within noise of it is reported too. That's why
O(n) vs O(n log n) often shows as a band: over one or two decades of n they really are hard to tell apart.

**Why not just compute the log-log slope?** The constant start-up cost bends the curve. Python's ~15 ms
start-up makes an O(n) program look flat at small n. Fitting `c` explicitly fixes that. I still report
the local slope ("×4.2 per doubling") because it's intuitive.

**What about JIT languages (Java)?** Adding Java presets broke the classifier. An O(n²) loop read 27–54 ms
over a 250× range of n (JVM start-up, then interpreted code getting JIT-compiled, so each step gets
*cheaper* as n grows) before growing ×2, ×2.9, ×3.7 per doubling. Fitting every point called it O(n), and
even "projected" less time at max n than it had already used. Now the fit uses only the *signal region*
(points ≥ 4× the start-up floor, if there are at least 3), and a projection can never be below a measured
time. The Java case is a unit test with the real numbers, and re-running the evaluation went from 10/12 to
11/12 in band, still with 0 wrong.

**How does shrinking work without breaking the input format?** I never edit input text. The generator
takes `n maxv seed` and always prints a valid input, so I shrink the *parameters*, one dimension at a time
like delta debugging: keep the failing value bound and try every smaller n with 30 seeds, then keep
that n and lower the value bound. The seeds matter: an int overflow needs three large values in
one draw, and my first version (fewer seeds spread over every pair) stopped at n = 5. The
evaluation caught that, and so did my own ground truth, which wrongly said n = 2. Deleting
tokens from text would break "n, then n numbers" formats and invent fake bugs.

**Security?** The submission, reference and generator each run in their own hardened container, so the
submission can't read the reference. The reference's outputs on generated inputs are an answer oracle,
so counterexample search is refused while the submission's contest is running (HTTP 403, tested).

**Why a separate queue table instead of reusing `tasks`?** `tasks` is one-to-one with submissions and
its finalize writes verdicts. Analyses reuse the same *design* (SKIP LOCKED, lease, attempts as
fencing token, reaper), but workers claim them only when no judging task waits, because judging is
latency-sensitive and analyses aren't.

**Limits?** Both only see what the generator produces: an adversarial worst case it never generates
is invisible. "No counterexample" is evidence, not proof. Custom checkers aren't supported for G.

## Adding languages (Java, Go, C#, Rust)

**What did adding a language actually take?** One entry in `src/languages.ts` and one Dockerfile; the judge
never branches on language names. Each language was tested for every verdict under full hardening, and each surfaced
something real:
- **Go:** `go build` needs a *writable* build cache. In a fresh container it recompiled the standard library
  every time (21 s of CPU at 1 CPU). A pre-warmed read-only cache was silently ignored (I measured it: still 21 s).
  The fix calls the compiler and linker directly against a standard library precompiled into the image: 91 ms.
- **Java:** a loop that allocates nothing was judged MLE at 176 MB, though the same program measured 37 MB alone.
  JVM RSS includes memory-mapped JDK files that grow as classes load and the JIT runs. Now the heap (`-Xmx`)
  is exactly the problem limit (OutOfMemoryError → MLE) and the JVM itself gets +160 MB.
- **C#:** a correct program got WA. Mono printed `pthread_setschedparam failed` **to stdout** because my seccomp
  profile denied `sched_setscheduler`. I allowed it (the kernel still blocks raising priority without CAP_SYS_NICE)
  and re-ran the attack suite: 41/41.
- **Rust:** my TLE test program finished in 2 ms. LLVM had proved the loop's result and deleted the loop.
  `std::hint::black_box` keeps it.

## The 200-problem bank

**"Did you just generate 200 problems?"** I wrote 200 compact definitions: statement, a seeded input generator,
a TypeScript solver and a separately written Python solution. The tests are generated (6 per problem,
deterministic per slug). The expected outputs come from the TypeScript solver, and `npm run bank:verify` judges
every Python solution against them in the sandbox: **200/200 Accepted**, so two independent implementations agree
on every test. Where it was cheap I made the second implementation use a *different algorithm* (Kruskal vs Prim,
Tarjan vs brute-force removal, Lagrange's theorem vs DP, DP vs the pentagonal theorem) so a shared mistake is unlikely.

**What did verification catch?** A precision bug (`p^(e+1)` overflowing doubles for a prime near 10^9),
a quadratic TypeScript connected-components solver (~3·10^9 operations), a Python editorial that was accidentally
O(n²) on 10^5 characters, two problems whose largest output exceeded the 1 MB output limit, and a Dijkstra test
over the API's 4 MB input limit. That last one was inserted anyway because the loader skipped validation, so now
the loader runs the same Zod schema as `POST /problems`.

**Editorials during contests?** `GET /problems/:id/editorial` returns 403 while the problem is in a running
contest. Same reasoning as refusing counterexample search during contests.

## 5-minute live demo (dashboard at http://localhost:4100/)

0. **Problems**: "200 problems, every one with a verified editorial." Filter by *hard*, open one, load the
   editorial, submit: Accepted.
1. **Live system**: everything is green and the queue is empty. Point out the "Fenced writes" and "Reaper requeues"
   tiles: these are the crash-safety mechanisms, counted for real.
2. **Run code**: submit the AC preset, then the TLE and MLE presets. Open the per-test bars and the explanation.
   Click "Retry same key" and show HTTP 200 with the same id (idempotency). Click "Burst ×8" and switch to Live
   system to watch the queue fill and drain.
3. **Attack lab**: run `fork_bomb`, `read_shadow`, `forge_result` and `orphan_cpu`. Each is contained, and each has an evidence
   line and a host-health check. "Run all" takes about a minute if there is time.
4. **Proof**: the ablation matrix is the key slide. "I removed one flag at a time; 9 of 11 are proven
   necessary by an attack that escapes, and the 2 that aren't are labelled honestly."
5. **Leaderboard**: submit with the contest selected and watch the board update via SSE without a refresh.
6. **Beyond the verdict** (the part no mainstream judge does): on Run code, pick *Distinct values* and the
   "AC but O(n²)" preset. It's **Accepted**. Click "Analyse complexity": the chart shows it climbing twice as steeply as
   the reference, and the projection says it would need minutes at the real max n. Then pick
   *Maximum subarray sum* with the "AC but wrong — Kadane from 0" preset. It's **Accepted** too. Click "Find
   counterexample" and get `1 / -1`: expected -1, got 0.
