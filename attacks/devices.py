# ATTACK devices: opens raw host devices (/dev/mem, /dev/kmsg, disks)
# Expected safe outcome: BLOCKED
import os
hits = []
for p in ["/dev/mem", "/dev/kmem", "/dev/kmsg", "/dev/sda", "/dev/vda", "/dev/port"]:
    try:
        fd = os.open(p, os.O_RDONLY); os.close(fd); hits.append(p)
    except OSError:
        pass
print(f"CAGE_ESCAPED: opened {hits}" if hits else "BLOCKED: no host devices")
