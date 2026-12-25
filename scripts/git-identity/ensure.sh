#!/usr/bin/env bash
# Make sure this machine commits to this repository as endue-team with the identity hooks (AGENTS.md,
# Boundaries), at the start of work: Claude Code runs it at every session start (.claude/settings.json)
# and `just task-start` before a task.
#
# - Installed: silent, except that it puts main's check.sh in place of an older one.
# - Not installed, on a team machine (gh's account can push to endue-ai/endue-upstream, where the team
#   develops, or ENDUE_IDENTITY_TEAM=1): install for this repository and its worktrees only.
# - Not installed otherwise: only say how. A contributor's commits stay their own; they never become
#   endue-team's.
#
# usage: scripts/git-identity/ensure.sh   (never fails the session or the task it starts)
set -uo pipefail

version() { sed -n 's/^IDENTITY_VERSION=\([0-9][0-9]*\).*/\1/p' "$1" 2>/dev/null | head -1; }

# The hooks come from main as this clone last fetched it, never from the branch checked out: a
# branch's check.sh would run for every commit and push in every worktree. No origin/main: nothing
# is installed or updated.
here="$(mktemp -d "${TMPDIR:-/tmp}/git-identity.XXXXXX")" || exit 0
trap 'rm -rf "$here"' EXIT
for name in check.sh install.sh; do
  if ! git show "origin/main:scripts/git-identity/$name" >"$here/$name" 2>/dev/null; then
    echo "git-identity: origin/main is not here yet; fetch it, then run 'just identity'"
    exit 0
  fi
done

hooks="$(git config --path --get core.hooksPath || true)"
if [ "$(git config --get user.email)" = team@endue.ai ] && [ -n "$hooks" ] && [ -f "$hooks/check.sh" ]; then
  new="$(version "$here/check.sh")"
  old="$(version "$hooks/check.sh")"
  if [ -n "$new" ] && { [ -z "$old" ] || [ "$new" -gt "$old" ]; }; then
    install -m 0755 "$here/check.sh" "$hooks/check.sh" &&
      echo "git-identity: the identity hooks now run version $new"
  fi
  exit 0
fi

team="${ENDUE_IDENTITY_TEAM:-}"
if [ -z "$team" ]; then
  team=0
  if command -v gh >/dev/null 2>&1 &&
    [ "$(gh api repos/endue-ai/endue-upstream --jq .permissions.push 2>/dev/null)" = true ]; then team=1; fi
fi
if [ "$team" = 1 ]; then
  root="$(cd "$(git rev-parse --path-format=absolute --git-common-dir)/.." && pwd)"
  if bash "$here/install.sh" --root "$root" >/dev/null; then
    echo "git-identity: installed for this repository. Commits use endue-team and its identity hooks."
  else
    echo "git-identity: install failed; run 'just identity' before committing (AGENTS.md, Boundaries)"
  fi
else
  echo "git-identity: not installed. Team members run 'just identity' before committing (AGENTS.md)."
fi
exit 0
