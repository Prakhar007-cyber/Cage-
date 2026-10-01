# Node.js sandbox image: the node binary copied from the official image, plus the Python supervisor.
FROM node:20-slim AS node
FROM python:3.12-slim
COPY --from=node /usr/local/bin/node /usr/local/bin/node
RUN apt-get update && apt-get install -y --no-install-recommends libstdc++6 && rm -rf /var/lib/apt/lists/* \
    && find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py /cage/
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
