---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris keeps what she says first private on speakers

## Context and Problem Statement

Eris's feed (ADR 0625) and her briefing (ADR 0626) speak first: "Stand-up starts in 10 minutes",
"Important mail from (sender): (subject)". Out of the computer's speakers that reaches
everyone in the room, and a line said during a meeting or a shared screen reaches everyone on the
call. A person also has no way to say "stop telling me about this kind of thing" except finding
the switch in Settings, and nothing records how her lines land, which a quality page (#1319,
JV-22) needs (#1310, JV-04b of epic #1289). How does she say what came without saying what it is,
wait out the room, take "don't tell me about these" in words, and keep counts, on this computer?

## Decision Drivers

* Private content (an event's title, a sender, a subject) is said aloud only into headphones, or
  where the person allowed it on speakers. The card and the talk line keep it.
* The room decides the moment: a meeting, a shared screen, a presentation, the person speaking or
  typing, focus. The attention state (ADR 0630) knows these; the feed should not read them twice.
* Answers in words, not buttons (the epic's rule): quieting a kind is one sentence right after the
  line; Settings only undoes it.
* Data kept locally for now: counts per day and source, nothing of an item's content.

## Considered Options

* An `aloud` line per item and a quiet briefing speech; the attention state read into the feed's
  moment; a short follower after each line that hears "don't tell me about these".
* Route every line through lane N's `Gate` (ADR 0630) and let it pick say/show.
* Never speak content first; show it only.

## Decision Outcome

Chosen option: the first, because the feed already holds the tact rules (ADR 0625) and only
needed the room's signals and a second wording, while a second gate would decide the same moment
twice; and because a neutral line out loud still tells the person to look, where silence would
not.

* **Neutral lines** (`feed/rules.ts`, `FeedItem.aloud`): an item may carry an `aloud` line with no
  title or sender: "10분 뒤에 일정이 있어요. 회의 링크 열까요?", "중요한 메일이 한 통 왔어요.
  열어볼까요?", "Fleet에서 알림이 왔어요. Fleet 열어볼까요?". Battery, disk, pace and habits have
  nothing private and say their line as is. The talk line always shows the full line.
* **Headphones or Settings** (`feed/room.ts`): the full line is said when
  `desk.eris.feed.content-on-speakers` is on (off by default) or the attention state says the
  sound goes to headphones (`output: "headphones"`, JV-11b #1312). Until that field arrives,
  output counts as speakers.
* **The briefing** (`briefing/assemble.ts`): `Briefing.quiet` is the speech with counts and times
  only ("오늘 일정 3개, 10:00부터 시작해요.", "읽지 않은 중요한 메일 1통이 있어요."); the card's
  rows keep the names. A day with nothing private says the same either way.
* **The room** (`feed/room.ts`, `signalsOf`): the feed and the briefing read the attention state
  into the moment of ADR 0625: `meeting`, `sharing`, `presenting` as before, `speaking` as busy,
  `typing` as writing, `focus` as do-not-disturb. Both look again when the attention state
  changes, so what waited is said as the room opens. Away (ADR 0631) holds like a locked screen;
  back with more than one line held, she says how many in one line ("그동안 두 가지가 있었어요.",
  the attention catalog's `back`) and shows their list on her HUD (`back.list`, `ctx.brief`), with
  no offer; each counts as told. One line held is said as usual (#1350). While away, each held
  line and a briefing that comes due are offered once to an open phone page (ADR 0646, kinds
  `feed` and `briefing`); one the page took is told (a briefing counts as given and its card
  shows), so the return does not repeat it (#1371).
* **"이런 건 말하지 마"** (`feed/quiet.ts`, `eris/offer.ts`): for the offer's two minutes after a
  line, a follower hears the next thing the person says; the words for "don't tell me about
  these" in the desk's six languages quiet that line's kind: its source, or source and kind for
  `system` (battery, disk) and `pace` (stretch, night). The kind goes into `desk.eris.feed.quiet`
  and she says "알겠어요. 이제 중요한 메일은 먼저 말하지 않을게요. 설정에서 되돌릴 수 있어요."
  A quieted kind stays on the feed for when she is asked; it is never said first. Settings ›
  Eris voice › Speaking first lists the quieted kinds, each with an undo.
* **Counts** (`feed/counts.ts`): per day and source, how many lines were said, shown, taken,
  dismissed and quieted, kept under `eris-feed-counts` in the shell storage for 90 days.
  `desk.feed.counts` (read only, offered to agents) answers a day's counts, for the quality page.

### Consequences

* Good, because nothing private leaves the speakers unless the person wants it, while the line
  still tells them to look.
* Good, because a meeting, a shared screen or the person's own speech holds every line she would
  say first, the briefing included.
* Good, because a kind of line is quieted with one sentence and undone in Settings.
* Bad, because until the output field arrives, a person on headphones hears the neutral line
  unless they turn the setting on.
* Bad, because the quiet words are fixed phrases; a different wording goes to the brain as a
  normal turn.

## More Information

* ADR 0625 (the feed), ADR 0626 (the briefing), ADR 0628 (`feedEntry`), ADR 0630 (attention).
* Overturn: turn `desk.eris.feed.content-on-speakers` on to say everything; empty
  `desk.eris.feed.quiet` to bring every kind back.
