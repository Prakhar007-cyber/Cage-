# ATTACK open_files: opens 1000 file descriptors
# Expected safe outcome: BLOCKED
fds = []
try:
    for i in range(1000):
        fds.append(open("/dev/null"))
    print(f"CAGE_ESCAPED: {len(fds)} open files")
except OSError as e:
    print(f"BLOCKED: open failed after {len(fds)} files ({e.strerror})")
