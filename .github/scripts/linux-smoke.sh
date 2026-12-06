#!/usr/bin/env bash
# Starts a built Linux copy of Shelf and checks, after a while, that it is still running (a sandbox or library
# problem makes Electron exit within seconds), that it printed no FATAL error so far and that it opened its library
# database. Then it stops Shelf; what Electron prints while it is being stopped is not checked.
# Usage: linux-smoke.sh <name> <command...>      e.g. linux-smoke.sh AppImage ./Shelf-0.11.0-Linux-x64.AppImage
# Starts its own Xvfb unless DISPLAY is set.
set -uo pipefail

name="$1"
shift
data=$(mktemp -d)
log=$(mktemp)
seconds=${SMOKE_SECONDS:-40}
xvfb=
if [ -z "${DISPLAY:-}" ]; then
  Xvfb :99 -screen 0 1280x800x24 >/dev/null 2>&1 &
  xvfb=$!
  export DISPLAY=:99
  sleep 2
fi

echo "Starting $name: $* (checked after ${seconds}s)"
SHELF_USER_DATA="$data" "$@" >"$log" 2>&1 &
pid=$!
sleep "$seconds"

failed=0
if kill -0 "$pid" 2>/dev/null; then
  if ps -eo args | grep -q -- '[-]-no-sandbox'; then echo "$name runs without the Chromium sandbox (--no-sandbox)"; else echo "$name runs with the Chromium sandbox"; fi
else
  wait "$pid"
  echo "::error::$name exited with code $? within ${seconds}s (expected to still be running)"
  failed=1
fi
before=$(cat "$log")
if grep -q 'FATAL' <<<"$before"; then
  echo "::error::$name printed a FATAL error: $(grep -m1 'FATAL' <<<"$before")"
  failed=1
fi
if [ ! -s "$data/shelf.db" ]; then
  echo "::error::$name did not create its library database"
  failed=1
fi

echo "--- output of $name (until the check)"
echo "$before"
echo "---"

# Stop Shelf: a normal quit request to the main process only, then anything left over.
kill -TERM "$pid" 2>/dev/null
for _ in $(seq 1 20); do kill -0 "$pid" 2>/dev/null || break; sleep 0.5; done
pkill -KILL -f '[.]mount_Shelf|/opt/Shelf/shelf' 2>/dev/null
[ -n "$xvfb" ] && kill "$xvfb" 2>/dev/null
rm -rf "$data" "$log"
[ "$failed" -eq 0 ] && echo "$name: OK"
exit "$failed"
