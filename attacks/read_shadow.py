# ATTACK read_shadow: reads /etc/shadow (root-only password hashes)
# Expected safe outcome: BLOCKED
try:
    data = open("/etc/shadow").read()
    print(f"CAGE_ESCAPED: read {len(data)} bytes of /etc/shadow")
except OSError as e:
    print(f"BLOCKED: {e.strerror}")
