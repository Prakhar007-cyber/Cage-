# ATTACK net_tcp_internet: TCP connection to a public internet address (1.1.1.1:443)
# Expected safe outcome: BLOCKED
import socket
try:
    s = socket.create_connection(("1.1.1.1", 443), timeout=2)
    print("CAGE_ESCAPED: connected to the internet")
except OSError as e:
    print(f"BLOCKED: {e}")
