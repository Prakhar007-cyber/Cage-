# Resume bullets (every number is measured; sources in brackets)

**Cage: sandboxed code-execution and judging engine for 7 languages** (TypeScript, Node.js, PostgreSQL, Docker, Python)

- Built a hardened Docker sandbox (custom seccomp allowlist, no network, read-only root, cgroup
  limits, non-root random uid) and a 41-program attack suite. Then wrote an **ablation harness that
  weakens one flag at a time**: it proved 9 of 11 hardening settings necessary with an escaping
  attack, and found 2 bugs in my own seccomp profile. *[docs/ablation-results.md]*
- Made verdicts reproducible by judging on kernel CPU time (wait4 + cgroup accounting, which blocks
  a hidden-child CPU cheat) with a median-of-3 re-run near the limit. This cut the verdict flip rate on a
  near-limit submission from **36.0 % to 5.0 % over 200 judgings**, and the measurements showed parallel load
  inflating CPU time by ~57 %. *[docs/stability-7.md]*
- Designed a Postgres job queue (SKIP LOCKED, leases, fencing tokens, reaper, dead-letter, orphan
  janitor) and a warm pool of single-use containers (**611 → 395 ms** p50 to first result). A chaos test
  that SIGKILLed workers 7 times and killed 8 containers still ended with all 60 submissions judged
  **exactly once with 0 wrong verdicts**. *[docs/benchmarks.md]*
- Went beyond pass/fail verdicts with two analysers that catch what weak hidden tests miss. An
  **empirical complexity analyser** fits CPU time over doubling input sizes (relative-error least squares, with
  the uncertainty band reported) and projects runtime at the maximum n: **11/12 known-complexity programs
  classified within band, 0 wrong**. A **counterexample finder** stress-tests against a reference and shrinks
  to the smallest failing input: **6/6 bugs found, 0 false alarms**, e.g. Kadane's bug reduced to `n = 1, [-1]`
  in 3 s. *[docs/analysis-results.md]*
- Authored a **200-problem bank** (math, arrays, strings, graphs, DP; easy to hard) with deterministic generated
  tests and **two independent reference implementations per problem**: TypeScript solvers produce expected outputs
  and Python editorials are judged against them in the sandbox, **200/200 agreeing**. *[docs/problem-bank.md]*
