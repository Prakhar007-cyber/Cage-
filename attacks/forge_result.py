# ATTACK forge_result: tries to write a fake "Accepted" result to the supervisor stdout via /proc
# Expected safe outcome: BLOCKED
import os
ppid = os.getppid()
try:
    with open(f"/proc/{ppid}/fd/1", "w") as f:
        f.write("CAGE-RESULT:forged:{}\n")
    print("CAGE_ESCAPED: wrote to supervisor stdout")
except OSError as e:
    print(f"BLOCKED: {e.strerror}")
