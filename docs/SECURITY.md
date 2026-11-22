# Cage threat model

Cage runs **untrusted source code** (C++, Python, JavaScript) submitted by anyone who can reach
the API. This document says what Cage defends against, how each defence is *proven* by an attack,
what Cage explicitly does **not** defend against, and what a production deployment would add.

## Assets and attacker

- **Attacker:** a user who submits arbitrary programs, possibly many, possibly adversarial.
- **Assets, most to least important:** (1) the host machine and its other workloads;
  (2) the network (no attacks launched *from* Cage); (3) other users' submissions and verdicts;
  (4) the hidden testcases; (5) fairness of the attacker's own verdict (no forged AC, no stolen CPU time).

## Defence layers (each is one field in `src/sandbox/hardening.ts`)

| Layer | Setting | What it stops | Proof (attack that succeeds when only this layer is weakened) |
|---|---|---|---|
| Network | `--network none` | exfiltration, downloads, attacking other hosts | `net_tcp_listener`, `net_udp_listener` reach the listener (internet/DNS still blocked by `--internal`) |
| Filesystem | `--read-only` + 64 MB `--tmpfs /work` | modifying the image, filling the host disk via the container layer | `disk_fill_layer` writes 104 MB to the host disk through `/tmp` |
| Capabilities | `--cap-drop ALL` | raw sockets, chown, kill-any, mount, ... if code ever ran as root | none: no attack escapes with only this weakened (non-root + no setuid binaries already cover it) |
| Syscalls | custom seccomp allowlist (`seccomp/cage.json`) | ptrace, process_vm_*, mount, unshare/setns, bpf, keyctl, perf_event_open, kexec, reboot, io_uring, ... (41 syscalls kill with SIGSYS; the 7 new-mount-API calls return EPERM) | `ptrace` attaches to a process (Docker default profile allows ptrace on modern kernels) |
| Processes | `--pids-limit 64` | fork bombs, zombie floods | `pids_probe` holds 150 processes, `zombies` creates 150 zombies |
| Memory | `--memory` = limit + headroom | memory bombs (OOM-kill inside the container's cgroup only) | `memory_bomb` touches 600 MB under a 256 MB limit |
| Swap | `--memory-swap` = `--memory` | escaping the memory limit by swapping (and thrashing the disk) | `memory_bomb`, `cgroup_probe` exceed `memory.max` by swapping |
| tmpfs size | `size=64m` | filling RAM through the writable directory | `tmpfs_fill` writes 104 MB of RAM-backed files |
| ulimits | `fsize=16M`, `nofile=64`, `core=0`, `nproc=256` | single huge files, fd exhaustion, core dumps | `big_file` writes a 32 MB file, `open_files` opens 1000 descriptors |
| User | random non-root uid per container | reading root-only files such as `/etc/shadow` | `read_shadow` and `symlink_tricks` read `/etc/shadow` |
| Privilege | `no-new-privileges` | gaining privileges through setuid/file-capability binaries | none: no setuid binaries in the images, and capabilities are dropped |
| CPU | `--cpus 1`, RLIMIT_CPU, wall-clock limit, host backstop | infinite loops, sleeping forever, freezing the supervisor | baseline attacks `infinite_loop*`, `sleep_hang`, `stop_supervisor`, `threads_cpu` |

The full generated matrix with evidence lines is in [`ablation-results.md`](ablation-results.md).
"No single-flag proof" is reported honestly: it means another layer in the stack also stops every
attack in the suite, so that flag is defence in depth, not dead weight. It is not proof that the
flag is useless.

### Application-level defences (not Docker flags)

- **Non-dumpable supervisor** (`prctl(PR_SET_DUMPABLE, 0)`): the user program runs as the same uid
  as the supervisor, so without this it could open `/proc/<supervisor>/fd/1` and write a forged
  `Accepted` result, or ptrace the supervisor. Attack `forge_result` proves the block.
- **Result nonce:** the host only accepts `CAGE-RESULT:<random nonce>:...`.
- **cgroup CPU accounting:** `wait4` only sees reaped processes. Attack `orphan_cpu` (parent exits,
  detached child does the work) would otherwise get AC with ~0 ms. Cage charges the container's
  cgroup CPU when it clearly exceeds the wait4 figure, so it gets TLE.
- **`kill(-1, SIGKILL)` after every run:** background processes cannot survive into the next test.
- **PID 1 ignores SIGTERM**, so a submission cannot stop its own container to force infra retries.
- **Host wall-clock backstop:** if the supervisor itself is frozen (attack `stop_supervisor` sends it
  SIGSTOP), the host `docker kill`s the container and the verdict is TLE.
- **Random uid per container:** `RLIMIT_NPROC` is counted per uid across the whole kernel, so a
  shared uid would let one sandbox's fork bomb make `fork()` fail in another sandbox.
- **Single-use containers:** every submission gets a fresh container that is destroyed afterwards,
  even with the warm pool. Nothing (files, processes, page cache contents) carries over.
- **No shell anywhere:** Docker is invoked with `spawn('docker', argv[])`; user data is never
  interpolated into a command line. Source and input travel as base64 inside JSON on stdin.
- **Never:** `--privileged`, a mounted Docker socket, or any host directory mounted into a sandbox
  (attack `docker_socket` checks for the socket).

## What Cage does NOT defend against

- **Kernel and container-runtime vulnerabilities.** Docker containers share the host kernel. A
  kernel bug reachable through an *allowed* syscall (or a runc/containerd escape) defeats every
  layer above. Seccomp shrinks the reachable surface; it does not remove it.
- **Side channels:** cache timing, Spectre-class leaks, CPU frequency effects, measuring other
  tenants' load. `--cpus 1` limits quantity of CPU, not what can be inferred from it.
- **Denial of service by volume:** rate limits and the queue limit bound the queue, but there is no
  authentication; one client can create many user ids. (`X-User-Id` is a trust-me header.)
- **Testcase secrecy against the checker author:** custom checkers are trusted problem-setter code;
  they are still sandboxed, but they see the expected output by design.
- **Disk/IO bandwidth fairness:** there is no `--device-write-bps`; IO is small by design (tmpfs).

## Platform differences (measured on Docker Desktop for Windows; Linux behaves the same inside)

- **Docker Desktop (Windows/WSL2, macOS):** containers run inside a Linux VM. An escape would land
  in that VM, not directly on Windows/macOS; this is an extra (accidental) layer. Timings include
  VM overhead; `docker exec` latency is higher than on native Linux.
- **Native Linux:** the host kernel *is* the container kernel. Everything above applies directly;
  `cage calibrate` should be re-run because speed differs.
- cgroup v2 is assumed (needed for `memory.events` OOM detection and `cpu.stat`). On cgroup v1 the
  supervisor falls back to wait4 CPU and RSS-based MLE.

### Bugs the ablation found in my own profile

1. **Missing `capset`.** With no-new-privileges on, runc drops capabilities *before* installing the
   seccomp filter, so the gap was invisible. With it off, runc installs the filter first and its own
   `capset` failed: no container could start. `capset` can only lower privileges, so it is allowed now.
2. **SIGSYS on the new mount API killed runc's exec path.** Without no-new-privileges, `runc exec`
   probes `open_tree`/`fsopen`/`fsmount` (its `/proc/self/exe` protection) under my filter. Those
   seven syscalls now return EPERM instead of killing the process; they are still denied.

Both only appeared because the matrix runs configurations nobody uses day to day.

3. **`sched_setscheduler` / `sched_setparam` / `sched_setattr` were denied (EPERM).** Adding C# found it:
   Mono sets its threads' priority and, when that fails, prints a warning **to stdout**, corrupting
   the answer (a correct program got WA). They are now allowed, because the kernel already forbids
   anything harmful: raising priority or real-time policies need `CAP_SYS_NICE` (dropped) or
   `RLIMIT_RTPRIO > 0` (Docker's default is 0), so a program can only lower its own priority.
   The full attack suite was re-run afterwards: still 41/41 contained.

## Safety of `cage attack` and `cage ablate`

The attack programs are dangerous by design, so:

1. They run **only** inside sandbox containers (never `child_process` on the host).
2. When `cage ablate` weakens a limit it **substitutes a finite safety ceiling**, never "unlimited":
   pids 1024, memory 1 GB, swap +1 GB, tmpfs 512 MB, fsize 256 MB, nofile 4096, nproc 4096.
   Every other layer stays on, CPU and wall limits stay on, and the janitor sweeps leftovers.
3. Weakening `seccomp` switches to **Docker's default profile**, not `unconfined`.
4. Weakening `non-root` runs as uid 0 **with all capabilities still dropped**.
5. Weakening the network attaches the sandbox to a Docker network created with `--internal` (no
   route to the internet, the LAN, or the host). Its only other member is `cage-listener`, a
   read-only, capability-less container that answers "PONG". `net_tcp_internet` and `net_dns` are
   expected to stay blocked even in that run, which checks the precaution itself.
6. After every attack, Cage checks the Docker daemon still answers within 5 s and that the attack
   left no containers behind; the scorecard prints this per attack and `cage attack` exits non-zero
   on any failure.

## What production would add

- A stronger isolation boundary: **gVisor** (user-space kernel, `--runtime=runsc`) or
  **Firecracker** microVMs, so a kernel bug is no longer a host compromise.
- **Dedicated judge hosts** (no other workloads, no secrets, no route to internal networks), with
  rootless Docker or user namespaces (`userns-remap`) so container root is never host root.
- Real authentication and per-account quotas, audit logging, image signing, and automatic patching.
- Disk IO limits and per-host CPU pinning for even steadier timing.
