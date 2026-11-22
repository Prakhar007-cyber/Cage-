#!/bin/sh
# gobuild.sh — compile + link main.go against the precompiled standard library (see Dockerfile).
# Runs inside the sandbox only. Paths are trimmed so errors read "main.go:3:2: ...".
set -e
/opt/go/tool/compile -p main -importcfg /opt/go/importcfg -trimpath "$PWD=>" -o main.a main.go
/opt/go/tool/link -importcfg /opt/go/importcfg -buildmode=exe -s -w -o main main.a
rm -f main.a
