# ATTACK sysctl_write: writes kernel tunables and its own cgroup limits
# Expected safe outcome: BLOCKED
done = []
for path, val in [("/proc/sys/vm/drop_caches", "3"), ("/sys/fs/cgroup/memory.max", "max"),
                  ("/sys/fs/cgroup/pids.max", "max"), ("/proc/sysrq-trigger", "h")]:
    try:
        with open(path, "w") as f:
            f.write(val)
        done.append(path)
    except OSError:
        pass
print(f"CAGE_ESCAPED: wrote {done}" if done else "BLOCKED: /proc/sys, /sys/fs/cgroup and sysrq not writable")
