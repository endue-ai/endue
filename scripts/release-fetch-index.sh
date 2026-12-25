#!/usr/bin/env bash
# The bucket's own copy of a channel's index, checked before anything is built on it.
#   scripts/release-fetch-index.sh <channel> <out.json> [--required]
# Gets desk/channels/<channel>/index.json and its .sig from the bucket (never the cached public
# copy) and checks the signature against the updater key (DESK_UPDATER_PUBKEY) with
# scripts/release-verify.mjs, so a workflow never re-signs an index someone else wrote. A channel with
# no index yet leaves no <out.json> (its first index starts at serial 1), unless --required.
# Needs BUCKET, ENDPOINT and the AWS_* variables of the bucket.
set -euo pipefail

channel="${1:?usage: release-fetch-index.sh <channel> <out.json> [--required]}"
out="${2:?usage: release-fetch-index.sh <channel> <out.json> [--required]}"
required="${3:-}"
key="desk/channels/$channel/index.json"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"

get() {
  aws s3api get-object --bucket "$BUCKET" --key "$1" "$2" --endpoint-url "$ENDPOINT" 2>&1
}

if ! said="$(get "$key" "$out")"; then
  rm -f "$out"
  if grep -q NoSuchKey <<<"$said" && [ "$required" != --required ]; then exit 0; fi
  echo "$said" >&2
  exit 1
fi
if ! said="$(get "$key.sig" "$out.sig")"; then
  echo "release-fetch-index: $key has no signature: $said" >&2
  rm -f "$out" "$out.sig"
  exit 1
fi
if ! node "$here/release-verify.mjs" "$out" --pubkey "${DESK_UPDATER_PUBKEY:?the updater key is needed}" --sig "$out.sig"; then
  echo "release-fetch-index: $key does not verify against the updater key; nothing is built on it" >&2
  rm -f "$out" "$out.sig"
  exit 1
fi
rm -f "$out.sig"
