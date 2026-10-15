#!/usr/bin/env python3
"""
supervisor.py - runs INSIDE every sandbox container. It is the only trusted code in there.

Two modes:
  idle  : PID 1 of the container. Does nothing except reap orphaned zombies. It ignores SIGTERM
          so a submission cannot shut its own container down to force infrastructure retries.
  run   : started per batch with `docker exec -i`. Reads one JSON request on stdin, writes files
          into /work, runs each command with limits, measures it with os.wait4 (user CPU, system
          CPU, peak RSS), and prints one result line: CAGE-RESULT:<nonce>:<json>.

Why measure here and not on the host? `docker exec` timing on the host includes Docker's own
latency (often 50-200 ms on Docker Desktop). os.wait4 gives the kernel's CPU accounting for
exactly the user's process, which is what makes verdicts fair.
"""
import base64
import ctypes
import json
import os
import resource
import select
import signal
import subprocess
import sys
import threading
import time

WORK = "/work"


def make_non_dumpable():
    # PR_SET_DUMPABLE=0 makes /proc/<our pid>/* owned by root and blocks ptrace/process_vm_readv
    # from the user's program (which runs as the SAME uid). Without this a submission could open
    # /proc/<supervisor>/fd/1 and write a forged "Accepted" result.
    try:
        ctypes.CDLL(None, use_errno=True).prctl(4, 0, 0, 0, 0)
    except Exception:
        pass


def idle():
    make_non_dumpable()
    signal.signal(signal.SIGTERM, signal.SIG_IGN)
    signal.signal(signal.SIGINT, signal.SIG_IGN)

    def reap(_sig, _frame):
        try:
            while os.waitpid(-1, os.WNOHANG)[0] > 0:
                pass
        except ChildProcessError:
            pass

    signal.signal(signal.SIGCHLD, reap)
    while True:
        signal.pause()


def read_oom_kills():
    # cgroup v2 memory.events counts OOM kills inside this container's cgroup.
    try:
        with open("/sys/fs/cgroup/memory.events") as f:
            for line in f:
                k, v = line.split()
                if k == "oom_kill":
                    return int(v)
    except OSError:
        pass
    return -1


def read_cgroup_cpu_s():
    # Total CPU used by EVERYTHING in this container's cgroup. wait4 only sees processes we reap,
    # so a submission could fork a detached child to do the work "for free"; the cgroup cannot be
    # fooled. It also includes our own small polling overhead, which is documented.
    try:
        with open("/sys/fs/cgroup/cpu.stat") as f:
            for line in f:
                k, v = line.split()
                if k == "usage_usec":
                    return int(v) / 1e6
    except OSError:
        pass
    return -1.0


def limits_for(cpu_kill_s, stack_mb):
    def apply():
        os.setsid()  # own process group, so we can kill the whole group at once
        cpu = max(1, int(cpu_kill_s + 0.999))
        # RLIMIT_CPU: the kernel sends SIGXCPU at the soft limit and SIGKILL at the hard limit.
        resource.setrlimit(resource.RLIMIT_CPU, (cpu, cpu + 1))
        resource.setrlimit(resource.RLIMIT_CORE, (0, 0))
        stack = stack_mb * 1024 * 1024
        _, hard = resource.getrlimit(resource.RLIMIT_STACK)
        if hard == resource.RLIM_INFINITY or hard >= stack:
            resource.setrlimit(resource.RLIMIT_STACK, (stack, hard))

    return apply


def kill_everything_else():
    # kill(-1) signals every process we may signal except PID 1 and ourselves: this removes any
    # background processes or daemons the submission left behind before the next run starts.
    try:
        os.kill(-1, signal.SIGKILL)
    except OSError:
        pass


def feed_stdin(pipe, data):
    try:
        pipe.write(data)
    except (BrokenPipeError, OSError):
        pass
    finally:
        try:
            pipe.close()
        except OSError:
            pass


def run_one(spec):
    out_limit = int(spec.get("output_limit", 65536))
    err_limit = int(spec.get("stderr_limit", 8192))
    wall_limit = float(spec["wall_limit"])
    stdin_data = base64.b64decode(spec.get("stdin_b64", ""))
    env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": WORK, "TMPDIR": WORK, "LANG": "C.UTF-8"}

    oom_before = read_oom_kills()
    cg_before = read_cgroup_cpu_s()
    start = time.monotonic()
    try:
        proc = subprocess.Popen(
            spec["cmd"], cwd=WORK, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
            stderr=subprocess.PIPE, close_fds=True,
            preexec_fn=limits_for(float(spec["cpu_kill"]), int(spec.get("stack_mb", 64))),
        )
    except OSError as e:
        return {"id": spec.get("id"), "spawn_error": str(e)}

    writer = threading.Thread(target=feed_stdin, args=(proc.stdin, stdin_data), daemon=True)
    writer.start()

    out_fd, err_fd = proc.stdout.fileno(), proc.stderr.fileno()
    bufs = {out_fd: bytearray(), err_fd: bytearray()}
    caps = {out_fd: out_limit, err_fd: err_limit}
    open_fds = {out_fd, err_fd}
    output_exceeded = wall_timeout = False
    status = rusage = None

    def kill_group():
        try:
            os.killpg(proc.pid, signal.SIGKILL)
        except OSError:
            pass

    while True:
        if open_fds:
            ready, _, _ = select.select(list(open_fds), [], [], 0.01)
            for fd in ready:
                chunk = os.read(fd, 65536)
                if not chunk:
                    open_fds.discard(fd)
                    continue
                room = caps[fd] + 1 - len(bufs[fd])
                if room > 0:
                    bufs[fd] += chunk[:room]
                # Output is streamed with a hard cap: we never buffer more than cap+1 bytes.
                if fd == out_fd and len(bufs[fd]) > out_limit and not output_exceeded:
                    output_exceeded = True
                    kill_group()
        else:
            time.sleep(0.005)
        if status is None:
            pid, st, ru = os.wait4(proc.pid, os.WNOHANG)
            if pid:
                status, rusage = st, ru
        if status is not None and not open_fds:
            break
        if status is not None and time.monotonic() - start > wall_limit + 0.5:
            break  # a background child still holds the pipe open; stop waiting for it
        if status is None and time.monotonic() - start > wall_limit:
            wall_timeout = True
            kill_group()
            _, status, rusage = os.wait4(proc.pid, 0)
            break

    wall = time.monotonic() - start
    cg_after = read_cgroup_cpu_s()
    kill_everything_else()
    oom_after = read_oom_kills()
    out = bytes(bufs[out_fd][:out_limit])
    err = bytes(bufs[err_fd][:err_limit])
    for p in (proc.stdout, proc.stderr):
        try:
            p.close()
        except OSError:
            pass
    return {
        "id": spec.get("id"),
        "exit_code": os.WEXITSTATUS(status) if os.WIFEXITED(status) else None,
        "signal": os.WTERMSIG(status) if os.WIFSIGNALED(status) else None,
        "cpu_user": rusage.ru_utime,
        "cpu_sys": rusage.ru_stime,
        "wall": wall,
        "cgroup_cpu": (cg_after - cg_before) if cg_before >= 0 else -1,
        "max_rss_kb": rusage.ru_maxrss,
        "oom_killed": oom_before >= 0 and oom_after > oom_before,
        "output_exceeded": output_exceeded,
        "wall_timeout": wall_timeout,
        "stdout_b64": base64.b64encode(out).decode(),
        "stderr_b64": base64.b64encode(err).decode(),
    }


def failed(r):
    return bool(r.get("spawn_error") or r["output_exceeded"] or r["wall_timeout"]
                or r["oom_killed"] or r["signal"] is not None or r["exit_code"] != 0)


def run_mode():
    make_non_dumpable()
    req = json.loads(sys.stdin.buffer.read())
    os.chdir(WORK)
    for name, b64 in req.get("files", {}).items():
        if "/" in name or name.startswith("."):
            raise ValueError("bad file name")
        with open(os.path.join(WORK, name), "wb") as f:
            f.write(base64.b64decode(b64))
    results = []
    for spec in req.get("runs", []):
        r = run_one(spec)
        results.append(r)
        if req.get("stop_on_failure") and failed(r):
            break
    line = "CAGE-RESULT:" + req["nonce"] + ":" + json.dumps({"results": results})
    sys.stdout.write(line + "\n")
    sys.stdout.flush()


if __name__ == "__main__":
    if len(sys.argv) > 1 and sys.argv[1] == "idle":
        idle()
    else:
        run_mode()
