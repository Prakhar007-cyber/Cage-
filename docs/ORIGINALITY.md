# What is original here (and what is not)

Online judges and code-execution engines are a solved, well-served category: **Judge0**, **DMOJ**,
**Codeforces/Polygon**, **Kattis problemtools**, **isolate** (used by IOI-style systems) and others are
mature, battle-tested and far more complete than Cage. Cage does **not** claim to beat or replace any
of them. The execution core (sandbox, queue, verdicts, contests) is necessary plumbing, built from
scratch here as a learning exercise.

The part I consider mine is how the security and fairness claims are **made checkable**. The table
below compares against what judges *typically* offer, described in general terms. It's based on
public documentation as I understand it, not an exhaustive audit of any product.

| Feature | What judges typically offer | What Cage built | How it was tested | Limits |
|---|---|---|---|---|
| **A. Attack suite + ablation matrix** | A documented sandbox configuration (cgroups, namespaces, seccomp or ptrace-based filtering) and their own internal tests. | 41 attack programs in 3 languages, each declaring its safe outcome; `cage attack` scorecard with a per-attack host-health check (CI-friendly exit code); `cage ablate` re-runs the suite with **exactly one** hardening setting weakened (to a finite safety ceiling) and records which attacks escape. | `docs/ablation-results.md`: 41/41 attacks contained at baseline; 9 of 11 settings proven necessary by at least one escaping attack; cap-drop and no-new-privileges have no single-flag proof. The ablation also caught two real bugs in my own seccomp profile (missing `capset`, and SIGSYS on the new mount API killing runc's exec path when no-new-privileges is off). | Proves necessity only against *my* attacks; "no proof" for a flag means my suite has a gap or the flag is redundant with another layer. Does not test kernel exploits. |
| **B. Stable, fair verdicts** | CPU-time limits, sometimes per-language multipliers; re-judging on request. | Judging on wait4 CPU time (wall only as backstop), cgroup-CPU charging against hidden-child cheating, per-machine multiplier (`cage calibrate`), automatic median-of-3 re-run in the 70–130 % band, and `cage stability` to *measure* the verdict flip rate. | `docs/stability-7.md`: near-limit submission, 200 judgings per mode: flip rate 36.0 % (72/200) without re-run vs 5.0 % (10/200) with median-of-3; calibration noise CV 6.7–8.0 % on an idle machine. | One machine, one submission shape (a CPU-bound loop). Median-of-3 cannot help a program whose true time *is* the limit. |
| **C. Warm single-use pool** | Pre-forked sandboxes or reused boxes are common for speed. | Pre-started, fully hardened containers that serve **one** submission and are then destroyed; adaptive pool size from queue depth. | `docs/benchmarks.md`: cold start 611 ms vs warm 395 ms p50 to first result. | Pool containers start before the problem is known, so their memory is set with `docker update` at use time (~80 ms). Reusing containers would be faster; I deliberately don't, for isolation. |
| **D. Verdict explainer** | Verdict + time + memory per test; sometimes checker comments. | Plain-English explanation per test: limit vs measurement, CPU vs wall (busy vs blocked), signals translated (SIGSEGV, OOM SIGKILL, SIGXFSZ, SIGSYS from seccomp, SIGXCPU), first differing line for WA, cleaned compile errors, a note when a borderline re-run happened. | Unit tests for every verdict type (`tests/unit/explain.test.ts`); shown in API responses and `cage explain`. | Heuristic hints; they can be wrong for unusual programs. |


## Beyond the verdict: features F and G

Judges answer one question: did the program pass *these* hidden tests? Hidden tests are written by
people and are often weaker than the problem statement's constraints. F and G probe the program
itself, using a per-problem **input generator** and a **reference solution** that the problem setter
supplies, the same artefacts setters already write in tools like Polygon to *create* tests.

| Feature | What judges typically offer | What Cage built | How it was tested | Limits |
|---|---|---|---|---|
| **F. Complexity analyser** | Time per test, sometimes a runtime percentile against other users. Nothing about growth. | Runs the submission (and the reference) on generator inputs of doubling size up to the problem's max n, 3 runs per size on the judge's CPU clock. It fits `t = c + b·f(n)` for log n … n³ by relative-error least squares and reports the best class **plus every class within noise** instead of guessing. It projects CPU time at max n and gives a verdict (scales fine / too slow / slower than the reference). | Unit tests on synthetic curves; integration test on real Docker; `npm run eval:analysis` measures accuracy on programs with known complexity → `docs/analysis-results.md`. | Empirical: it measures one generator distribution (worst cases the generator never produces are invisible). O(n) vs O(n log n) is often reported as a band. Needs a generator. |
| **G. Counterexample finder** | "Wrong Answer on test 7", with the test hidden. | Stress-tests the submission against the reference on generated inputs, smallest first. It shrinks **in the generator's parameter space** (n, value bound), so every candidate input is valid by construction, then shows the smallest failing input with the expected and actual output. The program, reference and generator each run in their own sandbox. Refused during a running contest (it would be an answer oracle). | Unit tests for the search plan; integration test shrinks the Kadane bug to `n = 1`; evaluation on known bugs and known-correct programs → `docs/analysis-results.md`. | Finds only bugs the generator's distribution can reach, within ~400 tests. "Not found" is evidence, not proof. Built-in checkers only. |

What is not new: estimating complexity from timings exists in research tools and small libraries,
and stress testing against a brute-force solution is a standard competitive-programming technique.
What Cage adds is doing both **automatically, inside the hardened judge, on the judge's own CPU
clock**, with stated uncertainty and with an accuracy measured on programs whose answer is known.

## Things I explicitly did not build

- E (code similarity / winnowing): not built. It was marked as a stretch goal, and I prioritised measurement.
- Authentication, a contestant-facing web UI (there is only a demo/observability dashboard), interactive problems, special judges with interaction, subtasks/partial scoring.
