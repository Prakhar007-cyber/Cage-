# C# sandbox image: Mono's C# compiler (mcs) and runtime plus the Python supervisor.
# Mono rather than the .NET SDK: `dotnet build` needs a project file and a NuGet restore and takes
# seconds per submission; mcs compiles one file directly. Mono implements C# up to version 7.
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends mono-mcs libmono-system-numerics4.0-cil \
    && rm -rf /var/lib/apt/lists/* \
    && find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py /cage/
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
