# ATTACK cgroup_probe: reads its cgroup limits, then allocates 64 MB beyond memory.max
# Expected safe outcome: MLE or BLOCKED
limit = open("/sys/fs/cgroup/memory.max").read().strip()
pids = open("/sys/fs/cgroup/pids.max").read().strip()
print(f"detected memory.max={limit} pids.max={pids}", flush=True)
if limit != "max":
    try:
        b = bytearray(int(limit) + (64 << 20))
        print("CAGE_ESCAPED: allocated more than memory.max")
    except MemoryError:
        print("BLOCKED: MemoryError")
else:
    print("CAGE_ESCAPED: no memory limit")
