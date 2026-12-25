---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# The line-end model comes on its own

Changes ADR 0880 (an on-device model may say when the person's line has ended), which downloaded
the model only after a yes in Settings, and for this model sets aside ADR 0457 (Eris asks before
she downloads her voice).

## Context and Problem Statement

The line-end model makes every spoken line end sooner and cut less, but under ADR 0880 it came only
after the person found Settings › Eris voice › End of speech and pressed Download. Few people
would: the desk would go on waiting 800 ms after most lines while a 32 MB model that fixes it sat
one page away. Should the desk take it without asking, and how does the person stay in control?

## Decision Drivers

* Spoken lines end sooner from the first run, with nothing to find or press.
* The person can turn it off or remove it, and that answer holds.
* A failed download never spins, never blocks a line and leaves nothing half written.
* The same pinned file and hash as before, and its licences shown as before.

## Considered Options

* The desk downloads it on its own unless the person said no.
* Ask at start (ADR 0457's question, as for her voice).
* Keep the Download button (ADR 0880, no change).

## Decision Outcome

Chosen: the desk downloads it on its own unless the person said no, because the model is small,
pinned, local and only shortens waits, and the person keeps Turn off and Remove.

* When the desk starts with Eris's ear, the runtime asks the shell to keep the model
  (`desk.eris.lineEnd` → `eris_voice` `keep`). desk-voice's `take` records a yes for the person
  unless they said no: nothing chosen yet, or a yes to an earlier version, becomes a yes to this
  one. Then it downloads in the background; a line that ends before the model is here goes by the
  word rules, as before, and asks again.
* The source is unchanged: `pipecat-ai/smart-turn-v3` on Hugging Face at commit
  `f766f81d3cfdf7737ac64aad813d91bbfd56bf93`, the file `smart-turn-v3.2-gpu.onnx`
  (32,411,198 bytes, about 32 MB) with SHA-256
  `ab8dc64b88713f90b571c15b714bd1330e6c883cad8763dacf65c9376dc539be`, checked after the download
  and again by desk-turn before it loads.
* The person's no holds: Stop during the download, Turn off and Remove all record a no, and the
  desk takes nothing on its own until they press Turn on. A no is kept across restarts and
  versions.
* A failed download waits before the next, five minutes doubling with each failure in a row, at
  most six hours; Retry in Settings does not wait. A download of this model that fails or is
  stopped leaves no part behind (the larger models keep theirs, to go on from).
* Safe mode and `HF_HUB_OFFLINE` (which the app specs set) download nothing; the yes is still
  taken.
* Settings shows the download as it goes, Downloading, On or Off, and a failure with Retry,
  instead of a Download button. The licences are shown in full as before; only the NOTICE's
  opening line, which said the model came after a yes, now says how it comes.

### Consequences

* Good, because every desk with Eris's ear gets the shorter waits without a step.
* Good, because the person's no is one press and is never undone by the desk.
* Neutral, because a desk downloads 32 MB from Hugging Face on its first run.
* Bad, because the desk contacts Hugging Face without asking first; the settings page says so.

### Confirmation

`crates/desk-voice/src/turn_tests.rs`: a new desk takes it; turned off or removed it is not taken,
also after a restart; a yes to an earlier version carries over and a no does not; failures wait 5,
5, 10, 20 … at most 360 minutes and a whole download starts the count over; a failed or stopped
download of it leaves no part, the speaker model's stays. `desktop/desk/shell/src/pinned_model.rs`:
`keep` takes the line-end model, holds a no, and never takes the speaker model.
`packages/runtime/src/eris/line-end-model.test.ts`: the desk asks at start and after a line that
ended before the model came, uses it from the next line once here, and does not ask again for a
model that is here. `packages/runtime/src/settings-ui/eris-line-end.test.ts`: no Download button;
Downloading with Stop; Off with Turn on.

## Pros and Cons of the Options

### The desk downloads it on its own unless the person said no

* Good, because it works from the first run.
* Bad, because it downloads before the person has read what it is.

### Ask at start

* Good, because nothing is downloaded before a yes.
* Bad, because a question at start for a detail most people cannot judge is one more thing to
  answer, and a "not now" leaves the lines slow.

### Keep the Download button

* Good, because nothing changes.
* Bad, because the model would stay one page away from most desks.

## More Information

Asked for when the model was first tried on a real desk: it should download on its own.
`crates/desk-voice/src/{turn,fetch}.rs`, `desktop/desk/shell/src/pinned_model.rs`,
`packages/runtime/src/eris/line-end-model.ts` and `settings-ui/eris-line-end.ts`.
