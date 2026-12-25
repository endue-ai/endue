---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# Her turn ear takes her voice out where the desk plays it

Amends [ADR 0853](0853-her-ears-never-take-her-own-voice-for-the-persons.md) (her ears never take
her own voice for the person's) and
[ADR 0617](0617-a-line-that-points-names-what-is-under-the-pointer.md) (a line that points).
Builds on [ADR 0610](0610-the-desk-plays-her-voice-so-the-person-can-cut-in.md) (the desk plays her
voice so the person can cut in).

## Context and Problem Statement

The ear of a spoken turn is a plain capture. Since ADR 0853 it hears nothing while a line of hers
sounds through the desk, and for 500 ms after the line ends (`VOICE_TAIL_MS`), because the room
still carries her voice and the recogniser still gives her words. With kept listening on, her ear
opens again as she ends a line. A person who answers right away ("응, 메일 확인해 줘") loses every
word said in that half second. The checklist already asks a tester to write that down (row 24 of
`docs/qa/eris-cut-in.md`).

The desk already takes her voice out of a capture. Her cut-in ear asks for `echo` (ADR 0610), and
the canceller subtracts what the desk's output played, by 25 dB or more in the synthesized rooms.
Only the cut-in ear uses it. The turn ear could ask for it too, and then wait only for the room's
last echo, which the canceller may miss, instead of the full 500 ms.

Two things depend on the turn ear being a plain capture. The core marks where the pointer is as a
spoken line begins, when a plain runtime capture opens, and never for an echo capture: a cut-in
ear opens as she begins to speak, not as the person does (ADR 0617). And the 500 ms tail also
covers words the recogniser gives late for her voice. The canceller does not remove words that were
already recognised.

## Decision Drivers

* The person's first words after her line are kept
* Her own words never become the person's line (ADR 0853 stands)
* A desk that cannot take her voice out hears as it did
* A spoken line still points where the pointer was as it began

## Considered Options

* The turn ear asks for her voice taken out where it can be, with a short tail and her line's end
  left out of what follows
* A shorter tail on the plain ear
* Open the turn ear only once her line has ended and the tail has passed

## Decision Outcome

Chosen option: "the turn ear asks for her voice taken out where it can be".

* Where the desk plays her voice itself (`bridge.out`), `openMic` asks the capture for `echo` as a
  preference (`captureEar(…, "prefer")`). Where the desk takes her voice out, the ear says so
  (`echoed`). Where it cannot, the ear stays a plain capture. The cut-in ear's own ask (`echo:
  true`, no ear without it) is unchanged.
* `soundingOut` counts her lines as before and also answers `playing()`: a line sounds now, or
  ended less than `ECHO_TAIL_MS` (150 ms) ago. It keeps `said()`, the text of the latest line's
  first piece.
* `pastHer` gets her voice (`TalkDeps.herVoice`). For an echoed ear it hears nothing while
  `playing()` holds, so it hears again 150 ms after her line instead of 500 ms. What it hears after
  leaves out the end of her line it begins with (`pastHerEnd`): what the canceller left of her last
  words, recognised late. The end counts as two words or more, or one word of three letters or
  more ("있어요", "you"), compared by letters and digits after NFKC. In a line without spaces
  (Japanese, Chinese), it counts as three characters or more. A plain ear, or an ear with no count
  of her lines, keeps the 500 ms tail.
* The core marks the start of a spoken line for a runtime capture that asks for `echo` at its
  first words heard while no line of hers plays (`core_audio/first_words.rs`), from the capture's
  own thread (`Core::spoken_marker`). A plain capture still marks as it opens. A cut-in ear hears
  words over her voice and marks nothing then. Without the desk's own output, the first words mark.

### Consequences

* Good, because words said 150 ms or more after her line are kept. Before, only words said 500 ms
  or more after were kept (a scripted bench: an answer 200 ms after her line kept "응 메일
  확인해줘" whole, where the plain ear kept "확인해줘").
* Good, because a desk without the canceller, or without its own output, hears exactly as before.
* Good, because a spoken line heard by the echoed ear points where the pointer was at its first
  words, which is closer to when the person began than when listening began.
* Bad, because a person who begins with the last word of her line, three letters or more, loses
  that word ("있어요?" after her "…있어요."). Only a leading run is left out, so her last words
  heard in the middle of the person's line stay.
* Bad, because the turn ear also becomes a cut-in ear while her line plays (the core makes one for
  every runtime echo capture with words). While the barge ear is open too, two echo captures run,
  and the second gets a new canceller that has not heard her yet.
* Neutral: 150 ms is an estimate of the room's last echo past the canceller, not measured in a
  room. Check it on a Mac with `docs/qa/eris-cut-in.md` (rows 24 and 25).

## Pros and Cons of the Options

### A shorter tail on the plain ear

* Good, because it is one number.
* Bad, because the plain ear hears her voice at full level until the room is quiet, so the
  recogniser turns its echo into words. Each word kept from the person is one of hers taken as a
  line.

### Open the turn ear only once her line has ended and the tail has passed

* Good, because nothing of hers is ever heard.
* Bad, because the person's first words are lost the same way, before the ear is open, and opening
  a capture adds its own start time.

## More Information

The plan's ninth step (accuracy 3: "an echo-cancelled turn ear"). The cut-in ear and the canceller
are ADR 0610's; which words count as hers over her voice is ADR 0757's and ADR 0853's, unchanged.
