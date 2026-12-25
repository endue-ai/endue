---
status: superseded by 0969
date: 2026-12-12
decision-makers: Team endue
---

# Fleet tells each run that needs you in one notice

Builds on ADR 0113 (notices that open what they are about) and ADR 0542 (Needs you).

## Context and Problem Statement

Needs you (ADR 0542) lists what waits for the person, but only while they look at Fleet or the agent
bar's number. An approval raises its own card; a local agent finishing, asking a question or stopping
on its limit raises nothing unless it runs in a desk terminal and rings the bell. Issue #872 asks for
one notice per run as it comes to need the person, saying which agent and why and offering the
action; ten agents finishing together as one notice; a sound only when chosen; and quiet hours.

## Decision Drivers

* No change to the core, the runtime or the specs: `ui.notify`, `desk.notify.dismiss` and
  `desk.notify.open` already carry a notice, its withdrawal and its click
* What is told is what Needs you holds: one rule set for the list, the count and the notices
* Nothing about what the person is looking at, and nothing again for what they already saw
* One-shot timers only; none while nothing is pending

## Considered Options

* Fleet's page tells: it already counts Needs you at every change, mounted at start
* The core tells, from the run items it writes
* A policy in the runtime watching the agent bar's count

## Decision Outcome

Chosen option: "Fleet's page tells". It holds the model the notices must agree with, and an app can
raise, withdraw and answer the click on its own notices.

* **What enters.** At each count the page compares Needs you's entries with the last; a run whose
  rule and `waitingFor` give a new reason (`approval`, `answer`, `limit`, `failed`, `quiet`,
  `done`) has entered. The first entries Fleet sees are where it starts from: a desk that starts
  says nothing about what already waited, which the board and the bar still show.
* **The notice.** The agent as the title; the reason's sentence from the catalogs as the body, with
  the question or result cut to 300 characters and control characters removed. Its button is
  Review (`desk.fleet.review`) for an approval, else Open (`desk.fleet.open-run`). A click
  (`desk.notify.open`) on a standing approval's notice opens its review, on another's the board at
  its run; one withdrawn, grouped or summed up opens Needs you.
* **Switches.** `desk.fleet.notify-<reason>`, all on but `quiet`; a finish shorter than
  `notify-after` seconds (60) is not told.
* **Looking.** No notice when Fleet's page has the keys with the run's card drawn, or
  `desk.windows.list` names the window in focus showing the run's local agent screen
  (`local:<agent>`), or the terminal's window whose shown tab (`endue.terminal.sessions`) is in the
  run's folder. The terminal is asked only while its window is in focus. An app cannot see whether
  the desk itself has the keys, so, as the terminal's own notices do, the window in focus counts.
  The terminal's session list names no process, so the tab is matched by its folder.
* **Bursts.** The notices raised within ten seconds of a burst's first: the fourth withdraws the
  three and raises "4 runs need you" (Open shows Needs you); a later one in the same ten seconds
  replaces it with the next count. No timer: the next notice reads the clock.
* **Withdrawn.** A run leaving Needs you (approved elsewhere, answered in its terminal, seen) takes
  its notice away with `desk.notify.dismiss`; a grouped notice goes with its last run. The
  notification centre keeps the row and the OS may keep what it showed.
* **Quiet hours.** `desk.fleet.quiet-hours` `{ start, end }` in the desk's zone, across midnight
  when the end comes first. Inside them a notice is held; one timer at their end raises a notice
  listing what still waits. With `quiet-approvals` (on) an approval comes through at once, silent.
* **Reminder.** `remind-after` minutes (0, off) after a waiting run is told, it is told once more
  if it still waits for the same reason, through the same switches, quiet hours and look.
* **Tones.** `desk.fleet.sound` (`none`) or `sounds[reason]` names one of three WAV files under
  `apps/fleet/ui/tones/`, written by `apps/fleet/tones.mjs` from sine notes, under the repository's
  licence. One plays per notice, one for a burst's notice when it is made (the most pressing reason
  that has a tone), none in quiet hours. Fleet's page plays it; automated browsers stay silent.

### Consequences

* Good: the notices, the list and the count never disagree; nothing outside `apps/fleet` changed.
* Good: a burst ends as one notice, and the person's quiet hours hold Fleet's notices whole.
* Bad: the first three of a burst flash before they become one, and the OS may keep them.
* Bad: a desk left on a run's own screen while the person is away swallows that run's notice; the
  board and the bar still count it.
* Bad: a terminal tab is matched by folder, so two runs in one folder are both "in view".
* Neutral: Fleet's notices are still subject to `desk.notify.dnd`; the terminal's own bell notices
  (ADR 0113) are unchanged and may come beside Fleet's.

## More Information

Issue #872. No spec change. `quiet-hours` and `sounds` are objects, which Settings leaves to
init.yaml or `settings.set`.
