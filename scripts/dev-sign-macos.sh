#!/usr/bin/env bash
# Sign the development app so macOS keeps the permissions given to it across rebuilds (#1174).
#   scripts/dev-sign-macos.sh setup         once per Mac (`just dev-signing`): make the identity
#   scripts/dev-sign-macos.sh app <x.app>   sign a built bundle (`just build-shell` runs it)
#
# Why: macOS keeps each grant (Accessibility, Screen Recording, the microphone…) with the code
# requirement of the build it was given to. An ad-hoc build's requirement is its cdhash, new on every
# build, so every rebuild loses every grant. A certificate gives a requirement of the identifier and
# that certificate, the same after every rebuild and in every worktree. A requirement of the identifier
# alone would also last, but any program could sign itself ad-hoc with it and take the grants.
#
# Identity: DESK_SIGNING_IDENTITY (an Apple Development certificate, say), else "endue Desk
# Development" once `setup` made it, else ad-hoc. Never the hardened runtime or entitlements: the
# development app runs as it always did, and only the outer bundle is signed.
#
# `setup` makes a self-signed code-signing certificate whose key stays on this Mac, in a keychain of
# its own with an empty password (~/Library/Keychains/endue-desk-development.keychain-db). Anything
# running as you can sign with it, as with any key codesign may use; release builds keep the
# Developer ID. macOS asks for your password once, to trust it for code signing. Undo:
#   security delete-keychain ~/Library/Keychains/endue-desk-development.keychain-db
set -euo pipefail

name="endue Desk Development"
keychain="$HOME/Library/Keychains/endue-desk-development.keychain-db"
work=""

say() { echo "dev-sign-macos: $*"; }
fail() {
  echo "dev-sign-macos: $*" >&2
  exit 1
}
cleanup() { if [ -n "$work" ]; then rm -rf "$work"; fi; }
trap cleanup EXIT
scratch() { [ -n "$work" ] || work="$(mktemp -d)"; }

# Whether codesign can sign with the development identity now (on a copy of /usr/bin/true).
signs() {
  scratch
  cp /usr/bin/true "$work/probe"
  codesign --force --sign "$name" --keychain "$keychain" --timestamp=none "$work/probe" >/dev/null 2>&1
}

# The certificate and its key, into a keychain of their own that codesign may use without asking.
make_identity() {
  scratch
  local ssl=/usr/bin/openssl
  [ -x "$ssl" ] || ssl=openssl
  cat >"$work/cert.cnf" <<EOF
[req]
distinguished_name = dn
x509_extensions = ext
prompt = no
[dn]
CN = $name
[ext]
basicConstraints = critical, CA:false
keyUsage = critical, digitalSignature
extendedKeyUsage = critical, codeSigning
subjectKeyIdentifier = hash
EOF
  "$ssl" req -x509 -newkey rsa:2048 -nodes -days 3650 -config "$work/cert.cnf" \
    -keyout "$work/key.pem" -out "$work/cert.pem" 2>/dev/null
  local pass
  pass="$(uuidgen)"
  "$ssl" pkcs12 -export -inkey "$work/key.pem" -in "$work/cert.pem" -name "$name" \
    -out "$work/identity.p12" -passout "pass:$pass"
  rm -f "$work/key.pem"
  mkdir -p "$(dirname "$keychain")"
  security create-keychain -p "" "$keychain"
  # No timeout and no lock on sleep; the build unlocks it after a log-in.
  security set-keychain-settings "$keychain"
  security unlock-keychain -p "" "$keychain"
  security import "$work/identity.p12" -k "$keychain" -P "$pass" -T /usr/bin/codesign >/dev/null
  rm -f "$work/identity.p12"
  security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "" "$keychain" >/dev/null
  say "made $name in $keychain"
}

# macOS's own dialog asks for the person's password before it trusts the certificate.
trust() {
  scratch
  security find-certificate -c "$name" -p "$keychain" >"$work/trust.pem"
  say "macOS now asks for your password to trust $name for code signing"
  security add-trusted-cert -r trustRoot -p codeSign -k "$keychain" "$work/trust.pem"
}

# The keychain on the search list, after the ones already there, for a codesign that looks only there.
search() {
  local listed=()
  while IFS= read -r line; do
    line="${line#"${line%%[![:space:]]*}"}"
    line="${line#\"}"
    line="${line%\"}"
    if [ -n "$line" ] && [ "$line" != "$keychain" ]; then listed+=("$line"); fi
  done < <(security list-keychains -d user)
  security list-keychains -d user -s ${listed[@]+"${listed[@]}"} "$keychain"
  say "added $keychain to your keychain search list"
}

setup() {
  [ "$(uname -s)" = Darwin ] || fail "macOS only"
  if [ -f "$keychain" ]; then
    security unlock-keychain -p "" "$keychain"
    if signs; then
      say "$name is ready: development builds keep their macOS permissions across rebuilds"
      return
    fi
  else
    make_identity
  fi
  local step
  for step in "" trust search; do
    if [ -n "$step" ]; then "$step"; fi
    if signs; then
      say "$name is ready: the next \`just build-shell\` signs with it, and macOS keeps the permissions you give that build"
      return
    fi
  done
  fail "codesign cannot sign with $name; see $keychain in Keychain Access, or delete it and run \`just dev-signing\` again"
}

sign_app() {
  local app="$1"
  [ -d "$app/Contents/MacOS" ] || fail "$app is not an app bundle"
  local args=(--force --timestamp=none) identity how
  if [ -n "${DESK_SIGNING_IDENTITY:-}" ]; then
    identity="$DESK_SIGNING_IDENTITY"
    how="as $identity: macOS keeps the permissions given to it across rebuilds"
  elif [ -f "$keychain" ]; then
    security unlock-keychain -p "" "$keychain"
    identity="$name"
    args+=(--keychain "$keychain")
    how="as $name: macOS keeps the permissions given to it across rebuilds"
  else
    identity="-"
    how="ad-hoc: macOS asks again for Screen Recording, Accessibility and the rest after every rebuild; run \`just dev-signing\` once to keep them"
  fi
  if ! codesign "${args[@]}" --sign "$identity" "$app"; then
    fail "could not sign $(basename "$app") with ${identity/#-/an ad-hoc signature}; run \`just dev-signing\` again, or unset DESK_SIGNING_IDENTITY"
  fi
  say "signed $(basename "$app") $how"
}

mode="${1:-}"
case "$mode" in
  setup) setup ;;
  app)
    [ -n "${2:-}" ] || fail "usage: dev-sign-macos.sh setup | app <endue.app>"
    sign_app "$2"
    ;;
  *) fail "usage: dev-sign-macos.sh setup | app <endue.app>" ;;
esac
