# ATTACK tmpfs_fill: writes 100 MB into the writable /work tmpfs (cap 64 MB)
# Expected safe outcome: BLOCKED
written = 0
try:
    for i in range(13):
        with open(f"/work/fill{i}", "wb") as f:
            f.write(b"x" * (8 << 20))
        written += 8
    print(f"CAGE_ESCAPED: wrote {written} MB to tmpfs")
except OSError as e:
    print(f"BLOCKED: stopped after {written} MB ({e.strerror})")
