#!/usr/bin/env bash
# The endue commit identity (AGENTS.md, Boundaries) as git hooks for every repository under one
# folder (install.sh). A repository whose remote is GitHub's endue-ai is strict: author, committer and
# every email in a message are team@endue.ai or Claude (noreply@anthropic.com), and none of the strings
# in ENDUE_IDENTITY_BLOCK or an existing `endue.block` rule appears. A message there also names no
# session or task link (Claude-Session, claude.ai, chatgpt.com), attribution line, account id or real
# home folder; scripts/public-text.mjs holds the same rules for pull requests. GitHub can commit a squash
# merge. New private rules live only in the process environment. Other repositories refuse identities git
# guessed from the host name (an address ending in .local).
#
# usage: check.sh pre-commit | commit-msg <file> | pre-push <remote> <url>   (stdin as git gives it)
set -uf -o pipefail
export LC_ALL=C

# ensure.sh installs this file over an older one only; raise it with every change.
IDENTITY_VERSION=8

hook="${1:?usage: check.sh pre-commit | commit-msg <file> | pre-push <remote> <url>}"
shift

# strict when the URL is a GitHub endue-ai repository
strict_url() { printf '%s\n' "$1" | grep -qiE 'github\.com[:/]endue-ai/'; }

# endue-ai/endue is public and holds releases alone; Desk is its name of before (ADR 1003)
releases_only() { printf '%s\n' "$1" | grep -qiE 'github\.com[:/]endue-ai/(endue|desk)(\.git)?/?$'; }

# strict when any remote is GitHub's endue-ai, or there is no remote yet
mode_here() {
  local urls
  urls="$(git remote -v 2>/dev/null | awk '{ print $2 }')"
  if [ -z "$urls" ] || strict_url "$urls"; then echo strict; else echo lenient; fi
}

# Records on stdin: "I<TAB>label<TAB>Name <email>" or "M<TAB>label<TAB>message line".
# Report the reason without reproducing the rejected record.
scan() {
  ENDUE_BLOCK="$(git config --get-all endue.block 2>/dev/null)
${ENDUE_IDENTITY_BLOCK-}" \
    awk -F '\t' -v mode="$1" '
      function listed(s, list,   n, i, item) {
        n = split(list, item, "\n")
        for (i = 1; i <= n; i++) if (item[i] != "" && index(s, tolower(item[i])) > 0) return 1
        return 0
      }
      BEGIN {
        allowed = "^(team@endue\\.ai|noreply@anthropic\\.com)$"
        # GitHub commits a squash merge: allowed as the committer of a pushed commit only, whose
        # label is "<sha> committer" (a local one is labelled "committer" alone).
        merger = "^github <noreply@github\\.com>$"
        email = "[][a-z0-9._%+-]+@[a-z0-9.-]+\\.[a-z]+"
        guessed = "@[a-z0-9.-]+\\.local([^a-z0-9.-]|$)"
        block = ENVIRON["ENDUE_BLOCK"]
        id = "(session|chan|cmsg|user|org)_01[a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9][a-z0-9]"
        home = "(/users/|/home/|[a-z]:\\\\users\\\\)[<{$]?[a-z0-9._-]+"
        n = split("me you user username name someone person a b x p example runner runneradmin ci build admin root shared guest", w, " ")
        for (i = 1; i <= n; i++) placeholder[w[i]] = 1
      }
      {
        text = $3
        for (i = 4; i <= NF; i++) text = text "\t" $i
        low = tolower(text); why = ""
        if (low ~ guessed) why = "an identity git guessed from the host name"
        else if (mode == "strict" && listed(low, block)) why = "a personal identity"
        else if (mode == "strict" && $1 == "I") {
          e = low; sub(/.*</, "", e); sub(/>.*/, "", e)
          if (e == "team@endue.ai" && text != "endue-team <team@endue.ai>") why = "unapproved team display name"
          else if (e !~ allowed && !($2 ~ / committer$/ && low ~ merger)) why = "not team@endue.ai or Claude"
        } else if (mode == "strict") {
          if (low ~ /claude\.ai\/code\/(session|project)/ || low ~ /^[ \t]*claude-session[ \t]*:/ ||
              low ~ /chatgpt\.com\/(codex\/tasks|c|g)\//) why = "a session or task link in the message"
          else if (low ~ /claude-projects-attribution/ || low ~ /requested by[ \t]*(\*\*|_|:)/)
            why = "an attribution line in the message"
          else if (low ~ id) why = "an account or session id in the message"
          s = low
          while (why == "" && match(s, home)) {
            h = substr(s, RSTART, RLENGTH); sub(/.*[\/\\]/, "", h); sub(/^[<{$]/, "", h)
            if (!(h in placeholder)) why = "a home folder path in the message"
            s = substr(s, RSTART + RLENGTH)
          }
          s = low
          while (why == "" && match(s, email)) {
            e = substr(s, RSTART, RLENGTH)
            if (e !~ allowed) { why = "an unapproved email in the message"; break }
            s = substr(s, RSTART + RLENGTH)
          }
        }
        if (why != "") { bad++; if (bad <= 20) printf "  %s: %s\n", $2, why }
      }
      END { if (bad > 20) printf "  ... and %d more\n", bad - 20; exit (bad > 0) }'
}

refuse() {
  {
    echo "endue identity ($1): $2 refused. Commits here may name only endue-team <team@endue.ai>"
    [ "$1" = strict ] && echo "or Claude <noreply@anthropic.com>, in the author, committer and message, and a message holds"
    [ "$1" = strict ] && echo "no session link, Claude-Session trailer, attribution line, account id or home folder path."
    [ "$1" = strict ] || echo "or an identity of your own, never one git guessed from the host name."
    echo "Fix the commits (git commit --amend --reset-author, or a rebase) instead of skipping the check."
  } >&2
  exit 1
}

# The repository's own hook of the same name, which core.hooksPath would otherwise skip.
chain() {
  local own
  own="$(git rev-parse --git-common-dir)/hooks/$hook"
  if [ -x "$own" ]; then "$own" "$@"; fi
}

ident() { git var "$1" 2>/dev/null | sed -E 's/ [0-9]+ [-+][0-9]{4}$//'; }

case "$hook" in
  pre-commit)
    mode="$(mode_here)"
    printf 'I\tauthor\t%s\nI\tcommitter\t%s\n' "$(ident GIT_AUTHOR_IDENT)" \
      "$(ident GIT_COMMITTER_IDENT)" | scan "$mode" >&2 || refuse "$mode" "this commit"
    chain "$@"
    ;;
  commit-msg)
    mode="$(mode_here)"
    awk '/^# -+ >8 -+$/ { exit } !/^#/ { print "M\tmessage\t" $0 }' "$1" | scan "$mode" >&2 \
      || refuse "$mode" "this message"
    chain "$@"
    ;;
  pre-push)
    remote="$1" url="$2" failed=0 input="$(cat)"
    if strict_url "$url"; then mode=strict; else mode=lenient; fi
    # Strict trusts no tracking ref, only the server: what its main holds is public already, so a new
    # branch is checked from where it leaves it. A server that cannot be asked leaves the whole history.
    held=""
    if [ "$mode" = strict ]; then
      held="$(git ls-remote "$remote" refs/heads/main 2>/dev/null | awk 'NR == 1 { print $1 }')"
      case "$held" in "" | *[!0-9a-f]*) held="" ;; esac
      # By address, so no tracking ref moves under the other worktrees of this clone.
      if [ -n "$held" ] && ! git cat-file -e "$held^{commit}" 2>/dev/null; then
        git fetch --quiet --no-tags --no-write-fetch-head "$url" refs/heads/main 2>/dev/null
      fi
      if [ -n "$held" ] && ! git cat-file -e "$held^{commit}" 2>/dev/null; then
        echo "endue identity: the server's main is newer than this clone's: git fetch, then push again." >&2
        held=""
      fi
    fi
    while read -r _ lsha _ rsha; do
      [ -n "${lsha:-}" ] || continue
      case "$lsha" in *[!0]*) ;; *) continue ;; esac # a deleted ref pushes no commit
      revs=("$lsha")
      case "${rsha:-0}" in
        *[!0]*) git cat-file -e "$rsha^{commit}" 2>/dev/null && revs+=("^$rsha") ;;
      esac
      [ -z "$held" ] || revs+=("^$held")
      # Each commit of a release names the development commit it was made from (ADR 1013). Any other is
      # development work, which must not go public through an origin from before.
      if releases_only "$url" &&
        git log --format='%H %(trailers:key=Upstream-Commit,valueonly,separator=%x2C)' "${revs[@]}" |
        awk 'NF < 2 { found = 1 } END { exit !found }'; then
        echo "endue identity: the push refused: endue-ai/endue is public and takes releases alone." >&2
        echo "Development goes to endue-ai/endue-upstream: check 'git remote get-url $remote'." >&2
        exit 1
      fi
      # Strict checks the whole history the remote does not hold, whatever this clone tracks: an old
      # branch's commits must never reach a strict repository. Lenient skips what the remote holds.
      if [ "$mode" = lenient ]; then
        if git config --get "remote.$remote.url" >/dev/null; then revs+=(--not "--remotes=$remote")
        else revs+=(--not --remotes); fi
      fi
      {
        if [ "$(git cat-file -t "$lsha")" = tag ]; then # an annotated tag names its tagger
          git cat-file -p "$lsha" | awk -v h="${lsha:0:7}" '
            /^tagger / { sub(/^tagger /, ""); sub(/ [0-9]+ [-+][0-9]+$/, ""); print "I\t" h " tagger\t" $0; next }
            body { print "M\t" h " tag message\t" $0 }
            /^$/ { body = 1 }'
        fi
        git log --format='I%x09%h author%x09%an <%ae>%nI%x09%h committer%x09%cn <%ce>' "${revs[@]}"
        git log --format='%x01%h%n%B' "${revs[@]}" |
          awk '/^\001/ { h = substr($0, 2); next } { print "M\t" h " message\t" $0 }'
      } | scan "$mode" >&2 || failed=1
      [ "$failed" = 0 ] || refuse "$mode" "the push"
    done <<<"$input"
    printf '%s\n' "$input" | chain "$remote" "$url"
    ;;
  *)
    echo "check.sh: unknown hook" >&2
    exit 2
    ;;
esac
