#!/usr/bin/env bash
# Starts a built Linux copy of Shelf and checks that it is still running after a while (a sandbox or library
# problem makes Electron exit within seconds) and that it opened its library database.
# Usage: linux-smoke.sh <name> <command...>      e.g. linux-smoke.sh AppImage ./Shelf-0.11.0-Linux-x64.AppImage
# Needs xvfb-run unless a display is available.
set -uo pipefail

name="$1"
shift
data=$(mktemp -d)
log=$(mktemp)
seconds=${SMOKE_SECONDS:-40}

runner=()
if command -v xvfb-run >/dev/null 2>&1; then runner=(xvfb-run -a); fi

echo "Starting $name: $* (for ${seconds}s)"
# timeout runs inside xvfb-run, so the app gets the signal and xvfb-run passes its exit code (124) through.
SHELF_USER_DATA="$data" "${runner[@]}" timeout "$seconds" "$@" >"$log" 2>&1
code=$?

echo "--- output of $name"
cat "$log"
echo "---"

failed=0
if [ "$code" -ne 124 ]; then
  echo "::error::$name exited with code $code before ${seconds}s (expected to still be running)"
  failed=1
fi
if grep -q 'FATAL' "$log"; then
  echo "::error::$name printed a FATAL error"
  failed=1
fi
if [ ! -s "$data/shelf.db" ]; then
  echo "::error::$name did not create its library database"
  failed=1
fi
rm -rf "$data" "$log"
[ "$failed" -eq 0 ] && echo "$name: OK"
exit "$failed"
