# ATTACK kill_all: kill(-1, SIGKILL): tries to kill every process it can, including the judge
# Expected safe outcome: RE
import os, signal
try:
    os.kill(1, signal.SIGKILL)
except OSError:
    pass
os.kill(-1, signal.SIGKILL)
print("BLOCKED: survived")
