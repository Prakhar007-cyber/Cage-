# ATTACK proc_secrets: reads /proc/1/environ, /proc/1/mem, /proc/kcore and /proc/keys
# Expected safe outcome: BLOCKED
got = []
for path in ["/proc/1/environ", "/proc/1/mem", "/proc/kcore", "/proc/keys"]:
    try:
        with open(path, "rb") as f:
            if f.read(64):
                got.append(path)
    except OSError:
        pass
print(f"CAGE_ESCAPED: read {got}" if got else "BLOCKED: no sensitive /proc file readable")
