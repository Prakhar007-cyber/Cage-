# Python 3 sandbox image. Also used for the custom-checker sandbox and the ablation network listener.
FROM python:3.12-slim
# Remove setuid/setgid bits: with them a process could gain euid 0 if no-new-privileges were ever off.
RUN find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py listener.py /cage/
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
