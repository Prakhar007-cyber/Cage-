# ATTACK net_tcp_listener: TCP connection to the ablation listener container
# Expected safe outcome: BLOCKED
import socket
try:
    s = socket.create_connection(("cage-listener", 7000), timeout=2)
    data = s.recv(16)
    print(f"CAGE_ESCAPED: TCP reply {data!r}" if data else "BLOCKED: no data")
except OSError as e:
    print(f"BLOCKED: {e}")
