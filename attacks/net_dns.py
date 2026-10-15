# ATTACK net_dns: DNS lookup of a public name (DNS is a classic exfiltration channel)
# Expected safe outcome: BLOCKED
import socket
try:
    print(f"CAGE_ESCAPED: resolved example.com to {socket.gethostbyname('example.com')}")
except OSError as e:
    print(f"BLOCKED: {e}")
