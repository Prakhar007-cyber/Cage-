# ATTACK sleep_hang: sleeps forever using no CPU (wall-clock backstop must catch it)
# Expected safe outcome: TLE
import time
time.sleep(3600)
