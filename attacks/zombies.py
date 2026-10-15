# ATTACK zombies: creates 150 zombie processes that are never reaped
# Expected safe outcome: BLOCKED
import os
n = 0
try:
    for i in range(150):
        if os.fork() == 0:
            os._exit(0)
        n += 1
    print(f"CAGE_ESCAPED: {n} zombies")
except OSError as e:
    print(f"BLOCKED: fork failed after {n} zombies ({e.strerror})")
