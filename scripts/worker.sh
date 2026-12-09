#!/bin/sh
set -eu

stop=0
trap 'stop=1; if [ -n "${wait_pid:-}" ]; then kill "$wait_pid" 2>/dev/null || true; fi' INT TERM
while [ "$stop" -eq 0 ]; do
  npm run feeds:run || printf '%s\n' 'Feed run failed; continuing at the next interval.' >&2
  if [ "$stop" -eq 0 ]; then
    npm run digests:run || printf '%s\n' 'Digest run failed; continuing at the next interval.' >&2
  fi
  if [ "$stop" -eq 0 ]; then
    sleep 300 &
    wait_pid=$!
    wait "$wait_pid" || true
    wait_pid=
  fi
done
