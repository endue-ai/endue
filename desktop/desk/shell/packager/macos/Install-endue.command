#!/bin/sh
# Finder opens this file from the disk image: the app, then its endue command on PATH. Accept
# explicit paths for managed installations, and --no-cli or --cli-only (ADR 0446).
set -eu
image=$(CDPATH='' cd -- "$(dirname -- "$0")" && pwd -P)
exec "$image/endue.app/Contents/Resources/install-endue" "$@"
