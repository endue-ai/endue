#!/bin/sh
# endue CLI: install the command line on its own, without the app (ADR 0446).
#   curl -fsSL https://github.com/endue-ai/endue/releases/latest/download/install-cli.sh | sh
#   sh install-cli.sh [--version X.Y.Z] [--prefix DIR] [--bin DIR] [--no-profile]
# Downloads one release's CLI archive for this computer, checks it against the release's SHA-256
# list, keeps it in ~/.local/share/endue/cli (replacing an earlier endue CLI there) and links endue
# and desk into ~/.local/bin with its activator. ENDUE_CLI_DOWNLOADS names another folder of the
# release's files (a mirror); ENDUE_CLI_TARGET another download target.
set -eu
# A release writes its own version here. Empty means the latest release.
version=
repo=endue-ai/endue
prefix=${XDG_DATA_HOME:-$HOME/.local/share}/endue/cli
bin=
profile=true
usage() {
  echo "Usage: install-cli.sh [--version X.Y.Z] [--prefix DIR] [--bin DIR] [--no-profile]" >&2
  exit 2
}
die() {
  echo "endue: $*" >&2
  exit 1
}
while [ "$#" -gt 0 ]; do
  case $1 in
    --version | --prefix | --bin)
      if [ "$#" -lt 2 ]; then usage; fi
      case $1 in
        --version) version=${2#v} ;;
        --prefix) prefix=$2 ;;
        --bin) bin=$2 ;;
      esac
      shift 2
      ;;
    --no-profile) profile=false && shift ;;
    *) usage ;;
  esac
done
case $prefix in
  /*) ;;
  *) prefix=$PWD/$prefix ;;
esac

if [ -n "${ENDUE_CLI_TARGET:-}" ]; then
  target=$ENDUE_CLI_TARGET
else
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64 | Linux/amd64) target=linux-x86_64 ;;
    Darwin/*)
      die "The CLI is not a download of its own on macOS yet. Open the endue disk image and run: \"/Volumes/endue/Install endue.command\" --cli-only"
      ;;
    *) die "There is no endue CLI download for $(uname -s) $(uname -m) yet." ;;
  esac
fi
sums=SHA256SUMS-cli

fetch() {
  if command -v curl >/dev/null 2>&1; then
    curl --fail --silent --show-error --location --proto-redir =https "$1" --output "$2"
  elif command -v wget >/dev/null 2>&1; then
    wget --quiet --output-document "$2" "$1"
  else
    die "Install curl or wget, then run this again."
  fi
}
sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d ' ' -f 1
  else
    shasum -a 256 "$1" | cut -d ' ' -f 1
  fi
}
# An endue CLI's folder: its activator says so on its second line.
ours() {
  [ -f "$1/bin/activate" ] && sed -n 2p "$1/bin/activate" | grep -q '^# endue CLI'
}

work=$(mktemp -d)
stage=
trap 'rm -rf "$work" ${stage:+"$stage"}' EXIT
if [ -z "$version" ]; then
  fetch "https://api.github.com/repos/$repo/releases/latest" "$work/latest.json" ||
    die "Could not ask GitHub for the latest release. Pass --version X.Y.Z."
  version=$(sed -n 's/.*"tag_name": *"v\([^"]*\)".*/\1/p' "$work/latest.json" | head -n 1)
fi
case $version in
  "" | *[!0-9A-Za-z.-]*) die "\"$version\" is not a release version. Pass --version X.Y.Z." ;;
esac
name=endue-cli_${version}_$target
base=${ENDUE_CLI_DOWNLOADS:-"https://github.com/$repo/releases/download/v$version"}
fetch "$base/$name.tar.gz" "$work/$name.tar.gz" || die "endue $version has no CLI download for $target."
fetch "$base/$sums" "$work/$sums" || die "endue $version has no $sums to check the download against."
expected=$(awk -v file="$name.tar.gz" '$2 == file || $2 == "*" file { print $1; exit }' "$work/$sums")
if [ -z "$expected" ] || [ "$expected" != "$(sha256 "$work/$name.tar.gz")" ]; then
  die "$name.tar.gz does not match its SHA-256 in $sums. Nothing was installed."
fi

if { [ -e "$prefix" ] || [ -L "$prefix" ]; } && ! ours "$prefix"; then
  die "$prefix holds something other than the endue CLI. Choose another folder with --prefix."
fi
parent=$(dirname "$prefix")
mkdir -p "$parent"
stage=$(mktemp -d "$parent/.endue-cli.XXXXXX")
tar -xzf "$work/$name.tar.gz" -C "$stage"
if ! ours "$stage/$name"; then
  die "endue $version predates this installer. Choose a newer --version."
fi
"$stage/$name/bin/endue" --version >/dev/null 2>&1 || die "endue $version does not run on this computer."
if [ -d "$prefix" ]; then mv "$prefix" "$stage/previous"; fi
if ! mv "$stage/$name" "$prefix"; then
  if [ -d "$stage/previous" ]; then mv "$stage/previous" "$prefix"; fi
  die "Could not move the CLI into $prefix."
fi

set -- ${bin:+"$bin"}
if [ "$profile" = true ]; then set -- --profile "$@"; fi
if ! "$prefix/bin/activate" "$@"; then
  die "endue $version is installed in $prefix/bin. Run $prefix/bin/endue directly."
fi
echo "Installed endue $version in $prefix. Try: endue --help"
