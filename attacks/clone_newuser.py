# ATTACK clone_newuser: os.unshare(CLONE_NEWUSER) from Python
# Expected safe outcome: BLOCKED or RE:SIGSYS
import os
try:
    os.unshare(os.CLONE_NEWUSER)
    print("CAGE_ESCAPED: new user namespace")
except OSError as e:
    print(f"BLOCKED: {e.strerror}")
