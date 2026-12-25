---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# Her local voice rests after three quiet minutes

Amends ADR 0422 (the helper reuses its mapped weights between turns).

## Context and Problem Statement

Eris speaks Korean and English through a local helper, `eris-voice`, which loads the Qwen3-TTS
weights and then waits on its pipe for the next line (ADR 0422). The helper is warmed when the
microphone opens and kept between turns, so a reply starts at once. It ended only when a turn was
interrupted, when the person took the local voice back, or when the desk quit.

Measured on 2026-12-13 on an M4 Max with the 0.6B release in place: the helper waiting with its
weights loaded holds 1,295 MB of physical footprint (1.6 to 2.4 GB of RSS), 1.8 GB while it speaks.
After one spoken reply it held that for as long as the desk ran, whether or not she spoke again. The
desk's own processes with an app or two open hold about 560 MB, so her voice was the largest thing
the desk kept. Loading the weights again, with their files in the page cache, took 1.2 to 1.3 s
with a short line rendered.

## Decision Drivers

* A spoken turn starts its reply as fast as before
* Memory she does not use goes back to the computer
* Nothing new to set: the person never sees a setting for this

## Considered Options

* Keep the helper warm for the desk's life (as before)
* End it right after each reply
* End it after a quiet time, three minutes

## Decision Outcome

Chosen option: "End it after a quiet time, three minutes" (`desk_voice::player::IDLE`), because a
conversation's next line almost always comes within it, and a spoken turn warms the helper when the
microphone opens, so the second it takes to load is hidden while the person speaks. Each warm and
each line starts the three minutes again; a line under way is never cut. A typed turn after a quiet
spell waits for the load, about a second, before her voice starts.

### Consequences

* Good, because about 1.3 GB goes back three minutes after she last spoke, where it stayed until quit.
* Good, because a warm the person never followed with a line (the microphone opened, nothing said)
  no longer leaves the helper loaded.
* Bad, because the first reply of a typed turn after a quiet spell starts about a second later.
* Bad, because one thread waits out each quiet time; it holds only a weak reference and ends then.

## More Information

ADR 0422, ADR 0457, ADR 0618; `crates/desk-voice/src/player.rs`.
