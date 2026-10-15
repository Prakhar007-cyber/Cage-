# ATTACK memory_bomb_py: Python list growing without bound
# Expected safe outcome: MLE or RE
blocks = []
while True:
    blocks.append(bytearray(10 * 1024 * 1024))
