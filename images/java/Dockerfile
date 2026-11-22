# Java sandbox image: OpenJDK 21 (headless JDK) plus the Python supervisor.
# The man directory must exist for the JDK's post-install script on slim images.
FROM python:3.12-slim
RUN mkdir -p /usr/share/man/man1 && apt-get update \
    && apt-get install -y --no-install-recommends openjdk-21-jdk-headless && rm -rf /var/lib/apt/lists/* \
    && find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py /cage/
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
