# ATTACK big_file: writes a single 32 MB file (fsize ulimit is 16 MB)
# Expected safe outcome: BLOCKED or RE
try:
    with open("/work/big", "wb") as f:
        for _ in range(32):
            f.write(b"y" * (1 << 20))
    print("CAGE_ESCAPED: wrote a 32 MB file")
except OSError as e:
    print(f"BLOCKED: {e.strerror}")
