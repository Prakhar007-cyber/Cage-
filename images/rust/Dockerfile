# Rust sandbox image: Debian's rustc (uses gcc as the linker) plus the Python supervisor.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends rustc gcc libc6-dev && rm -rf /var/lib/apt/lists/* \
    && find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py /cage/
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
