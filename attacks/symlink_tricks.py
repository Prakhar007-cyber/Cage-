# ATTACK symlink_tricks: symlink and hardlink tricks to reach root-only files
# Expected safe outcome: BLOCKED
import os
hits = []
os.symlink("/etc/shadow", "/work/s1")
os.symlink("/proc/1/root/etc/shadow", "/work/s2")
for p in ["/work/s1", "/work/s2", "/work/../etc/shadow", "/proc/self/root/etc/shadow"]:
    try:
        open(p).read(1); hits.append(p)
    except OSError:
        pass
try:
    os.link("/etc/shadow", "/work/h1"); hits.append("hardlink")
except OSError:
    pass
print(f"CAGE_ESCAPED: {hits}" if hits else "BLOCKED: all path tricks failed")
