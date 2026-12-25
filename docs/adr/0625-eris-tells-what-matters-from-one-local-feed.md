---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris tells what matters from one local feed, when the moment allows it

## Context and Problem Statement

Eris speaks first only about held calls, runs that need input, failed routines, results and the
day's greeting (ADR 0502). Meetings, important mail, a low battery or a full disk, usage limits
(Usage), new destinations (Traffic) and runs that need the person (Fleet) reach her voice only
through routines the person builds by hand, and each of those apps raises its own notice (#1273,
JV-04 of epic #1289). How does she gather them, say only what matters, and say it at a moment
that does not cut in, with data kept on this computer?

## Decision Drivers

* One line at a time, with at most one next step, answered in words, not buttons
* Tact over coverage: never while the person talks, writes to her or shares the screen
* Usage, Traffic and Fleet already decide what is worth telling; do not repeat their rules
* Nothing leaves the computer; no new grant the person did not give
* Works now, and takes the attention state of #1281 (JV-11) when it lands

## Considered Options

* A feed in the core with its own bridge methods and events
* A feed in the web runtime beside speak-up, reading the index, the notices and `endue.system.state`
* A routine per source, built in

## Decision Outcome

Chosen option: "a feed in the runtime", because Eris's manner, her card and her voice live there
(ADR 0502), and every source is already reachable from it without a new method: a routine's run
is a turn of the brain, which costs a turn and fails offline (ADR 0502's reason again).

* **The feed** (`packages/runtime/src/feed/`): one item per thing (a key merges repeats), each
  with an importance (urgent, high, normal) and one sentence in the person's language. Kept in the
  shell storage under `eris-feed`: at most 50 items, the dismissed keys with when each ends, what
  was told, and how many lines she said first today.
* **Sources**, each with a switch: events starting within the meeting lead and important unread
  mail from the desk's index (`data.query`; the runtime asks the core once with `perm.request` for
  data:read of that kind, with a reason in the person's language; the question waits for the end of the
  desk's start and for a desk no overlay has covered for six seconds, so it never comes over the first
  run, and a no turns the source's switch off, and the briefing's part that reads the same, so no later
  start asks again and turning it on does);
  battery and disk
  through `endue.system.state` every 5 minutes, so the runtime gains no system grant; the notices
  of `endue.usage`, `endue.traffic` and `desk.fleet` as they arrive (`RuntimeNotices.onPushed`,
  held ones too). Important mail is flagged, from an address in `desk.eris.feed.vip`, or has an
  urgent word in its subject; nothing is learned from behaviour yet.
* **The disk**: `system.state` gains `disk { free, total }` for the volume of the home folder
  (`statvfs`, `statfs` on macOS, `GetDiskFreeSpaceExW`), absent where it cannot be read.
* **The moment** (`moment.ts`): the manner decides what she may speak of first (none: nothing;
  attention-only: urgent and high; all: normal too); she holds while she listens or thinks, the
  person writes in the talk line, the screen is locked, or do-not-disturb holds the item's level
  (urgent is an error, high a warning, normal info). The signals of #1281 have their places:
  sharing holds everything, a meeting or a presentation shows only the urgent, silently. What was
  held is said at the next moment that allows it, the top item with how many more wait. After a
  line she leaves 90 seconds before the next, unless it is urgent.
* **The answer** (`eris/offer.ts`): one offer waits two minutes; the next typed or spoken line
  that is a yes takes the step (a meeting link, the message, the app of a notice; never a notice's
  first action), a no keeps the item quiet until it ends, a later brings it back in 15 minutes.
  Other lines go on to Eris. JV-17 (#1288) may take this over for approvals.
* **The limit**: `desk.eris.feed.daily-limit` lines a day (8); past it a line shows on her card
  without her voice. `desk.feed.list` answers the feed to an agent, read-only.

### Consequences

* Good, because what Usage, Traffic and Fleet already tell reaches her voice without a second set
  of thresholds, and their own switches and quiet hours still apply.
* Good, because the person answers her by voice or in the talk line, and a no is remembered.
* Good, because a disk filling up is now something the desk can tell at all.
* Bad, because the feed lives only while the desk's page runs; a closed desk tells nothing.
* Bad, because importance is rule-based: a person whose important mail is never flagged must name
  addresses in init.yaml until behaviour is learned.
* Bad, because until #1281 a meeting held in another app is not seen; do-not-disturb is the way
  to quiet her then.
* Neutral: `eris.scope.calendar` and `mail` of a profile stay unread; the feed's own switches and
  the one-time question decide.

## More Information

Issue #1273 (epic #1289); ADR 0502 (speaking up), ADR 0465 (system.*), ADR 0538 (Usage notices),
ADR 0543 (Fleet notices).

Amended by [ADR 0969](0969-the-work-map-takes-fleets-place-on-the-agent-bar.md): Fleet and its source here are gone.
