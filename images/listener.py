#!/usr/bin/env python3
"""
listener.py - the ONLY network target used by `cage ablate` when the network flag is weakened.

It runs in its own container on an `--internal` Docker network (no route to the internet or the
host LAN). It answers TCP on 7000 and UDP on 7001 with "PONG", so an attack can prove that it
reached *something* over the network without Cage ever letting it reach a real host.
"""
import socket
import threading


def tcp():
    s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s.bind(("0.0.0.0", 7000))
    s.listen(16)
    while True:
        conn, _ = s.accept()
        try:
            conn.sendall(b"PONG\n")
        finally:
            conn.close()


def udp():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    s.bind(("0.0.0.0", 7001))
    while True:
        _, addr = s.recvfrom(512)
        s.sendto(b"PONG\n", addr)


threading.Thread(target=udp, daemon=True).start()
tcp()
