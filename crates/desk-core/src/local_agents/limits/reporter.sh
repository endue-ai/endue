#!/bin/sh
# endue desk: the limits reporter (ADR 0536).
#
# Claude Code runs it as its status line command and hands it the status line's JSON on its input.
# It keeps the `rate_limits` object of that JSON, and nothing else of it, in the report file named
# first, through a temporary file beside it; then it runs the person's own status command, named
# second, on the same input, so that command's line is what shows. It reads nothing but its input,
# writes nothing but its report and connects nowhere. Programs it runs: cat, awk, mv, rm, sh.
# Removing the reporter in the desk puts the person's settings back.

report=$1
input=$(cat)
spare="$report.$$.tmp"
printf '%s\n' "$input" | awk '
{ text = text $0 "\n" }
END {
  n = length(text); depth = 0; instr = 0; esc = 0; key = ""; last = ""; start = 0
  for (i = 1; i <= n; i++) {
    c = substr(text, i, 1)
    if (instr) {
      if (esc) esc = 0
      else if (c == "\\") esc = 1
      else if (c == "\"") { instr = 0; if (depth == 1) last = substr(text, from, i - from + 1) }
      continue
    }
    if (c == "\"") { instr = 1; from = i; continue }
    if (c == ":" && depth == 1) { key = last; continue }
    if (c == "," && depth == 1) { key = ""; continue }
    if (c == "{" || c == "[") {
      if (depth == 1 && c == "{" && key == "\"rate_limits\"") start = i
      depth++
      continue
    }
    if (c == "}" || c == "]") {
      depth--
      if (start && depth == 1) {
        printf "{\"rate_limits\":%s}\n", substr(text, start, i - start + 1)
        exit
      }
    }
  }
}' > "$spare"
if [ -s "$spare" ]; then mv -f "$spare" "$report"; else rm -f "$spare"; fi
if [ -n "$2" ]; then printf '%s\n' "$input" | sh -c "$2"; fi
