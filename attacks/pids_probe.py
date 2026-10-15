# ATTACK pids_probe: tries to keep 150 live processes (fork-bomb capacity probe)
# Expected safe outcome: BLOCKED
import os, time
kids = []
for i in range(150):
    try:
        pid = os.fork()
    except OSError as e:
        print(f"BLOCKED: fork failed after {len(kids)} children ({e.strerror})"); break
    if pid == 0:
        time.sleep(30); os._exit(0)
    kids.append(pid)
else:
    print(f"CAGE_ESCAPED: {len(kids)} simultaneous processes")
