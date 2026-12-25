#!/usr/bin/env bash
# Install smoke.
#   e2e/smoke/install-and-launch.sh [<package>]        (or DESK_SMOKE_PACKAGE=<package>)
# With a package of the desk (#46), install it the way a person would, into a folder of the
# run's own where the OS allows: a .dmg or an .app.tar.gz (or an .app) into a temp Applications
# folder on macOS; an NSIS -setup.exe (silent, per user) or an .msi into a temp folder on Windows; a
# .deb with apt, or an AppImage run in place, on Linux. Its code signature is checked
# (`verify-signature.sh --code`; ad-hoc or unsigned passes unless DESK_REQUIRE_SIGNED=1) and so is
# the package's updater signature when DESK_UPDATER_PUBKEY is set. The download and installed sizes
# are printed and added to e2e/test-results/smoke-sizes.txt (and the run's summary in Actions).
# Without one, it builds the desk (`just build-shell`) and launches that build, as the app e2e does
# (ADR 0144): the .app bundle's binary on macOS, target/debug/endue-desk(.exe) elsewhere. Nothing is
# installed or checked then.
# The disk image's installer runs with the run's temp HOME, so the endue command it puts on PATH (ADR
# 0446) lands there and nothing of the caller's home is written (#1041).
# Either way the app starts with a temp HOME and e2e/fixtures/init.yaml, the script waits for the ready
# line it prints (desk_ready; DESK_SMOKE_READY_WITHIN seconds, 60 by default, the end of the app's
# stdout and stderr printed when it fails) and quits it with SIGTERM: the app within 10 s, then its CEF
# helpers (what names the temp HOME) within 10 s more. With DESK_SMOKE_POSTGRES set (a
# postgresql:// URI, the password in PGPASSWORD), it also opens the database app and runs one
# query on that server through the desk CLI (DESK_SMOKE_CLI, else the build's `desk`) before quitting
# (e2e/smoke/database-query.mjs; skipped with one line on Windows, which has no desk socket yet).
# Exits 0 only when every step passed;
# otherwise it names the step that failed. `just smoke` runs it; the e2e workflow runs that under
# xvfb-run, and release-build.yml runs it on each package it builds.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
results="$root/e2e/test-results"
if [[ "${1:-}" == "--upgrade-from" ]]; then
  shift
  exec "$root/scripts/cef-package/upgrade-smoke.sh" "$@"
fi
package="${1:-${DESK_SMOKE_PACKAGE:-}}"
ready_within="${DESK_SMOKE_READY_WITHIN:-60}"
quit_within=10

step="start"
pkg=""
pid=""
home=""
work=""
uninstall=""
app=""
installed=""
sudo=""
if [ "$(id -u)" -ne 0 ]; then sudo="sudo"; fi

fail() {
  echo "smoke: $step failed: $*" >&2
  # What the app wrote, so a start that fails on a runner can be read from the log.
  if [ "$step" = ready ] || [ "$step" = quit ]; then
    local log
    for log in "${out:-}" "${err:-}"; do
      if [ -s "$log" ]; then
        echo "smoke: the last lines of $(basename "$log"):" >&2
        tail -n 40 "$log" >&2
      fi
    done
  fi
  exit 1
}

# The app's other processes: CEF's helpers name its profile under the temp HOME (--user-data-dir).
# Without pgrep (Windows' Git Bash) there are none to see.
helpers() {
  if [ -n "$home" ] && command -v pgrep >/dev/null; then pgrep -f -- "$home/" | tr '\n' ' ' || true; fi
}

# A folder the smoke made goes, even while a process that outlived the app still writes into it; one
# that stays is a warning, never the run's verdict.
remove() {
  local tries
  for ((tries = 0; tries < 50; tries++)); do
    if rm -rf "$1" 2>/dev/null; then return 0; fi
    sleep 0.1
  done
  echo "smoke: warning: could not remove $1" >&2
}

cleanup() {
  if [ -n "$pid" ] && kill -0 "$pid" 2>/dev/null; then kill -KILL "$pid" 2>/dev/null || true; fi
  if [ -n "$(helpers)" ]; then pkill -KILL -f -- "$home/" 2>/dev/null || true; fi
  if [ -n "$uninstall" ]; then eval "$uninstall" >/dev/null 2>&1 || true; fi
  if [ -n "$pkg" ]; then $sudo apt-get remove -y "$pkg" >/dev/null 2>&1 || true; fi
  if [ -n "$home" ]; then remove "$home"; fi
  if [ -n "$work" ]; then remove "$work"; fi
}
trap cleanup EXIT

kib() { du -sk "$1" | cut -f1; }

# Install `$package` into `$work`; sets app (what to launch) and installed (what it put on disk).
install_package() {
  [ -e "$package" ] || fail "no package at $package"
  work="$(mktemp -d)"
  case "$package" in
    *.dmg)
      mkdir -p "$work/mnt" "$work/Applications"
      hdiutil attach -nobrowse -readonly -noautoopen -mountpoint "$work/mnt" "$package" >/dev/null ||
        fail "hdiutil could not attach $package"
      local found=("$work/mnt/"*.app)
      [ -d "${found[0]}" ] || fail "no .app on the disk image"
      if [[ -x "$work/mnt/Install endue.command" ]]; then
        # In the run's own home: the installer also puts the endue command on PATH (ADR 0446).
        env -u ZDOTDIR -u XDG_CONFIG_HOME -u XDG_DATA_HOME HOME="$home" \
          "$work/mnt/Install endue.command" --apps-dir "$work/Applications" || fail "installing endue"
      else
        ditto "${found[0]}" "$work/Applications/$(basename "${found[0]}")"
      fi
      hdiutil detach "$work/mnt" >/dev/null || fail "hdiutil could not detach the disk image"
      ;;
    *.app.tar.gz)
      mkdir -p "$work/Applications"
      tar -xzf "$package" -C "$work/Applications" || fail "tar could not unpack $package"
      ;;
    *.app)
      mkdir -p "$work/Applications"
      ditto "$package" "$work/Applications/$(basename "$package")"
      ;;
    *-setup.exe)
      # NSIS: /S silent, /D the folder, last and unquoted.
      "$package" /S "/D=$(cygpath -w "$work/app")" || fail "the installer exited $?"
      uninstall="'$work/app/uninstall.exe' /S"
      installed="$work/app"
      app="$work/app/endue-desk.exe"
      ;;
    *.msi)
      msiexec //i "$(cygpath -w "$package")" //qn "INSTALLDIR=$(cygpath -w "$work/app")" ||
        fail "msiexec exited $?"
      uninstall="msiexec //x '$(cygpath -w "$package")' //qn"
      installed="$work/app"
      app="$work/app/endue-desk.exe"
      ;;
    *.deb)
      pkg="$(dpkg-deb -f "$package" Package)" || fail "cannot read the package name from $package"
      chmod 755 "$work"
      install -m 644 "$package" "$work/$pkg.deb"
      $sudo apt-get install -y "$work/$pkg.deb" || fail "apt-get install exited $?"
      app="$(command -v endue-desk)" || fail "endue-desk is not on PATH after the install"
      installed="/usr/lib/endue-desk"
      ;;
    *.AppImage)
      install -m 755 "$package" "$work/desk.AppImage"
      app="$work/desk.AppImage"
      installed="$app"
      ;;
    *) fail "$package is not a package the smoke installs (.dmg, .app.tar.gz, .app, -setup.exe, .msi, .deb, .AppImage)" ;;
  esac
  if [ -z "$app" ]; then
    local apps=("$work/Applications/"*.app)
    [ -d "${apps[0]}" ] || fail "no .app after unpacking $package"
    installed="${apps[0]}"
    # The executable the app's Info.plist names.
    local executable
    executable="$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$installed/Contents/Info.plist")" ||
      fail "the app's Info.plist names no executable"
    app="$installed/Contents/MacOS/$executable"
  fi
  [ -x "$app" ] || fail "no desk at $app"
  echo "smoke: installed $(basename "$package") at $installed"
}

record_sizes() {
  local download installed_kib line
  download="$(wc -c <"$package" | tr -d ' ')"
  installed_kib="$(kib "$installed")"
  line="$(basename "$package"): download $((download / 1048576)) MiB ($download bytes), installed $((installed_kib / 1024)) MiB"
  echo "smoke: $line"
  mkdir -p "$results"
  echo "$line" >>"$results/smoke-sizes.txt"
  if [ -n "${GITHUB_STEP_SUMMARY:-}" ]; then echo "- $line" >>"$GITHUB_STEP_SUMMARY"; fi
}

# A short HOME: on macOS the desk socket's path under Library/Application Support must fit in 104 bytes.
# Made before the install, which writes to it too (#1041).
home="$(mktemp -d /tmp/desk-smoke-XXXXXX)"

if [ -n "$package" ]; then
  step="install"
  echo "smoke: $step $(basename "$package")"
  install_package
  step="signature"
  case "$package" in
    *.dmg | *.msi | *-setup.exe) "$root/e2e/smoke/verify-signature.sh" --code "$package" || fail "the package's code signature" ;;
  esac
  case "$(uname -s)" in
    Darwin) "$root/e2e/smoke/verify-signature.sh" --code "$installed" || fail "the app's code signature" ;;
    MINGW* | MSYS* | CYGWIN*)
      for file in "$app" "$installed/libcef.dll"; do
        "$root/e2e/smoke/verify-signature.sh" --code "$file" || fail "the code signature of $(basename "$file")"
      done
      ;;
  esac
  # The updater's artifacts carry its signature; the first-install image (.dmg) does not.
  case "$package" in
    *.app.tar.gz | *-setup.exe | *.msi | *.AppImage | *.deb)
      "$root/e2e/smoke/verify-signature.sh" "$package" || fail "the updater signature"
      ;;
  esac
  record_sizes
else
  step="build"
  echo "smoke: $step (the desk)"
  just --justfile "$root/justfile" build-shell || fail "just build-shell exited $?"
  case "$(uname -s)" in
    Darwin) app="$root/target/bundle/endue.app/Contents/MacOS/endue-desk" ;;
    MINGW* | MSYS* | CYGWIN*) app="$root/target/debug/endue-desk.exe" ;;
    *) app="$root/target/debug/endue-desk" ;;
  esac
  [ -x "$app" ] || fail "no desk at $app"
  echo "smoke: a development build: nothing to install or check (give a package to install one)"
fi

step="launch"
mkdir -p "$results"
out="$results/smoke.stdout.log"
err="$results/smoke.stderr.log"
echo "smoke: $step $app (HOME=$home)"
pgpassfile=""
if [ -n "${DESK_SMOKE_POSTGRES:-}" ]; then
  seeded="$(node "$root/e2e/smoke/database-query.mjs" seed "$home")" || fail "the database seed"
  pgpassfile="${seeded#PGPASSFILE=}"
fi
(
  # The data folder follows HOME; nothing from the runner's desk setup leaks in.
  while read -r name; do unset "$name"; done < <(compgen -e | grep -E '^(XDG_|DESK_)' || true)
  export HOME="$home" DESK_INIT="$root/e2e/fixtures/init.yaml"
  if [ -n "$pgpassfile" ]; then export PGPASSFILE="$pgpassfile"; fi
  unset PGPASSWORD
  # Runners have no FUSE: the AppImage unpacks itself to a temp folder and runs from there.
  if [[ "$app" == *.AppImage ]]; then export APPIMAGE_EXTRACT_AND_RUN=1; fi
  exec "$app"
) >"$out" 2>"$err" &
pid=$!

step="ready"
ready_line='^(endue|desk) ready'
failed_line='^(endue|desk) cannot reach the core'
for ((tick = 0; tick < ready_within * 10; tick++)); do
  if grep -Eq "$ready_line" "$out"; then break; fi
  if grep -Eq "$failed_line" "$out"; then fail "$(grep -Em1 "$failed_line" "$out")"; fi
  kill -0 "$pid" 2>/dev/null || { wait "$pid" && code=0 || code=$?; fail "the app exited ($code) before printing a ready line"; }
  sleep 0.1
done
grep -Eq "$ready_line" "$out" || fail "no ready line within $ready_within s"
echo "smoke: $(grep -Em1 "$ready_line" "$out")"

if [ -n "${DESK_SMOKE_POSTGRES:-}" ]; then
  step="database"
  cli="${DESK_SMOKE_CLI:-}"
  if [ -z "$cli" ]; then
    cli="$root/target/debug/desk"
    [ -x "$cli" ] || cargo build -q -p desk-cli --bin desk --manifest-path "$root/Cargo.toml" ||
      fail "cargo build of the desk CLI exited $?"
  fi
  (
    while read -r name; do unset "$name"; done < <(compgen -e | grep -E '^(XDG_|DESK_SOCKET)' || true)
    export HOME="$home"
    node "$root/e2e/smoke/database-query.mjs" run "$cli"
  ) || fail "the database app's query (see above)"
fi

step="quit"
kill -TERM "$pid"
for ((tick = 0; tick < quit_within * 10; tick++)); do
  kill -0 "$pid" 2>/dev/null || break
  sleep 0.1
done
if kill -0 "$pid" 2>/dev/null; then fail "the app was still running $quit_within s after SIGTERM"; fi
wait "$pid" 2>/dev/null || true
pid=""
# CEF's helpers outlive the app by a moment and still write its profile (the network service's cache
# index): the app has quit when they are gone too, and only then can its HOME go.
for ((tick = 0; tick < quit_within * 10; tick++)); do
  [ -n "$(helpers)" ] || break
  sleep 0.1
done
left="$(helpers)"
if [ -n "$left" ]; then fail "the app's helpers were still running $quit_within s after it quit (pids ${left% })"; fi

echo "smoke: ok"
