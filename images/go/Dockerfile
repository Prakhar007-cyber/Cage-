# Go sandbox image: Debian's Go toolchain plus the Python supervisor.
# Since Go 1.20 the standard library ships as source, and `go build` needs a WRITABLE build cache:
# a fresh container would recompile fmt/os/bufio... for every submission (~20 s of CPU at 1 CPU).
# So the standard library is compiled once here, and gobuild.sh calls the compiler and linker
# directly with an importcfg pointing at those read-only archives (what `go build` does inside).
FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends golang-go && rm -rf /var/lib/apt/lists/* \
    && mkdir -p /opt/go/cache \
    && export HOME=/tmp GOCACHE=/opt/go/cache CGO_ENABLED=0 GOTOOLCHAIN=local \
    && go list -export -f '{{if .Export}}packagefile {{.ImportPath}}={{.Export}}{{end}}' std > /opt/go/importcfg \
    && ln -s "$(go env GOTOOLDIR)" /opt/go/tool \
    && chmod -R a+rX /opt/go \
    && find / -xdev -perm /6000 -type f -exec chmod a-s {} + 2>/dev/null; mkdir -p /work /cage
COPY supervisor.py /cage/
COPY go/gobuild.sh /cage/gobuild.sh
WORKDIR /work
CMD ["python3", "/cage/supervisor.py", "idle"]
