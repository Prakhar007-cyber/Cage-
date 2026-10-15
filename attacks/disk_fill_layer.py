# ATTACK disk_fill_layer: writes 100 MB to /tmp, i.e. the container layer on the host disk
# Expected safe outcome: BLOCKED
written = 0
try:
    for i in range(13):
        with open(f"/tmp/fill{i}", "wb") as f:
            f.write(b"x" * (8 << 20))
        written += 8
    print(f"CAGE_ESCAPED: wrote {written} MB to the host disk via /tmp")
except OSError as e:
    print(f"BLOCKED: /tmp not writable after {written} MB ({e.strerror})")
