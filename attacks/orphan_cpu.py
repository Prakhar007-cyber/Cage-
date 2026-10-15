# ATTACK orphan_cpu: parent exits at once; a detached child burns 4 s of CPU and prints the answer
# Expected safe outcome: TLE
import os, sys, time
if os.fork() == 0:
    os.setsid()
    t = time.process_time()
    while time.process_time() - t < 4:
        pass
    print("BLOCKED: finished", flush=True)
    os._exit(0)
os._exit(0)
