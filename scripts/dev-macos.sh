#!/usr/bin/env bash
# Launch Services makes Desk the owner of its privacy prompts. It opens the output paths
# in the new app, where /dev/stdout and /dev/stderr do not refer to this terminal.
set -euo pipefail
streams="$(mktemp -d)"
streams="$(cd "$streams" && pwd -P)"
cleanup() {
  # A failed launch might never have opened either FIFO.
  for pid in $(jobs -pr); do kill "$pid" 2>/dev/null || true; done
  rm -rf "$streams"
}
interrupt() {
  # The GUI process belongs to launchd. Forward the interrupt only to the instance
  # attached to this invocation's stdout, even when another checkout is running.
  local pid
  pid="$(/usr/sbin/lsof -nP -a -d 1 -c '/^endue-desk$/' -Fpn |
    awk -v path="n$streams/out" '/^p/ { pid = substr($0, 2) } $0 == path { print pid; exit }')" || true
  if [[ -n "$pid" ]]; then kill -TERM "$pid" 2>/dev/null || true; fi
  exit 130
}
trap cleanup EXIT
trap interrupt INT TERM HUP
mkfifo "$streams/out" "$streams/err"
cat "$streams/out" &
cat "$streams/err" >&2 &
/usr/bin/open -n -W --stdout "$streams/out" --stderr "$streams/err" target/bundle/endue.app &
wait "$!"
