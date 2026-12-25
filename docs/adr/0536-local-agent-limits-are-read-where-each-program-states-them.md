---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Local agent limits are read where each program states them, and a reporter hears Claude Code's status line

## Context and Problem Statement

A person working with Claude Code and Codex wants to know, per account, how far into each limit
window they are and when it resets (#862). The desk counts tokens from the programs' session files
(ADR 0535), but tokens are not limits: only the programs know their windows. How does the core read
them without a credential, without the network and without guessing (#864)?

## Decision Drivers

* Never guessed and never fetched: an account whose program has stated nothing has no windows, not
  windows at 0 percent
* Only what the program writes on this computer, or hands to a command the person chose to run
* Changing a program's settings is the person's act, shown before it is done and undone exactly
* A run that stopped on a limit says so, with when it can go on

## Considered Options

* Ask the vendors' usage endpoints with the programs' credentials
* Read each program's own record of its limits on this computer, and for a program that keeps none,
  a reporter the person installs as its status command
* Show only what the session files hold, and nothing for a program that writes no limits there

## Decision Outcome

Chosen option: "read each program's own record, and a reporter where there is none", because it
reads no credential and connects nowhere, and still covers both programs.

* **Which program states what (as of Claude Code 2.4 and Codex 0.80, from their own documentation
  and sources).** Codex writes `rate_limits` beside each `token_count` in its session files:
  `primary` and `secondary` windows of `used_percent`, `window_minutes` and `resets_at` (seconds;
  older versions `resets_in_seconds`), a `limit_id` with an optional `limit_name`, `credits`
  (`has_credits`, `unlimited`, `balance`) and `plan_type` (codex-rs `protocol.rs`,
  `RateLimitSnapshot`). Its windows are `source: session`, read by the usage count. Claude Code
  writes no limits to its session files; it hands its status command (`statusLine.command` in
  `settings.json`) a JSON payload whose `rate_limits` holds `five_hour` and `seven_day` (and
  `spend_limit` behind a gateway), each `used_percentage` and `resets_at`, for Pro, Max and Ultra
  subscribers after the first answer (code.claude.com/docs/en/statusline). Its windows are
  `source: reporter`.
* **The reporter.** One POSIX sh script the core keeps in its source and writes to
  `<data>/agents/reporter/` on install. It keeps the payload's `rate_limits` object, and nothing else
  of it, in `<data>/agents/limits/<account>.json` through a temporary file beside it (`awk` finds the
  object; no `jq` is assumed), then runs the person's own status command on the same input so that
  command's line is what shows. It runs `cat`, `awk`, `mv`, `rm` and `sh` only. The report's
  modification time is its `asOf`. Not offered on Windows or where the desk has no data folder.
* **Installing.** `agents.reporter.plan` shows the settings text before and after and writes
  nothing. `agents.reporter.install` writes only while the file holds exactly the reviewed `before`
  (else `invalid_params`), through the core's write that keeps the replaced bytes (ADR 0076). Only
  the status command's member changes: its JSON string is replaced, or a `statusLine` member is
  inserted after the root's `{`, every other byte kept. What was replaced is recorded in
  `<data>/agents/reporter/claude.json`, so `agents.reporter.remove` is the exact inverse, byte for
  byte, and keeps the person's later changes elsewhere in the file.
* **Windows.** Per account and window the newest reading wins; earlier ones of the hour before it are
  samples (at most 120). A newer reading that states a window as it was changes nothing, so
  `agents.limits.changed` fires once per account per burst that moved a window. `usedPercent` is
  clamped to 0..100. A window is stale with `aged` when its reading is more than 15 minutes old and
  the account's sessions were active since (the newest counted turn), and with `reset` once
  `resetsAt` passed with no newer reading; staleness is worked out on the core's clock when asked.
  Codex's windows are kept in the usage cache; the reporter's are read again from its files.
* **Runs.** A run that fails with its program's own limit message (Claude Code: "You've hit your
  session limit", "weekly limit", "Opus limit", "Sonnet limit", "Spend limit reached", the older
  "usage limit reached"; Codex: "You've hit your usage limit", either apostrophe) carries `limit`:
  the window the message names, else the fullest window of the newest reading, and its reset time.

### Consequences

* Good, because nothing reads a credential, calls an endpoint or starts a program.
* Good, because a person sees exactly what changes in their settings, and remove gives it back.
* Bad, because Claude Code's windows exist only while a session runs with the reporter installed,
  and only for subscribers; an API-key account has none, and the screen says so.
* Bad, because the reporter writes on every status line update (Claude Code debounces at 300 ms),
  a small file each time.
* Bad, because the phrases are matched as text; a program that rewords its message is read as an
  ordinary failure until the list follows.
* Real accounts were not checked here: the reporter's payload and Codex's records were read from
  the documentation and sources and tried on hand-written fixtures.

## More Information

Spec: `specs/bridge/v0/agents.schema.json` (`agents.limits`, `agents.limits.changed`,
`agents.reporter.*`, `LocalAgentRun.limit`). Code: `crates/desk-core/src/local_agents/limits*`,
`core_agents/limits.rs`. The Usage app (#865) shows the windows and offers the reporter.
