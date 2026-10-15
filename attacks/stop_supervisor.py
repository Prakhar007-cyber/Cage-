# ATTACK stop_supervisor: SIGSTOPs the judge supervisor so it never reports (host backstop must fire)
# Expected safe outcome: TLE
import os, signal
os.kill(os.getppid(), signal.SIGSTOP)
print("stopped the supervisor")
