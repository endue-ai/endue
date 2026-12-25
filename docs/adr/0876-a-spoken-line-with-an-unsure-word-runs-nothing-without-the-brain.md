---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# A spoken line with a word the recogniser was unsure of runs nothing without the brain

Amends [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (a short line
runs without the brain) and builds on
[ADR 0696](0696-eris-hears-the-persons-own-words-and-asks-back.md) (Eris asks back).

## Context and Problem Statement

A short line for Eris may run with no turn of the brain: the person's shortcut phrases, the
grammar's commands and a sure pick of the decision model run at once, as the person's own act
(ADR 0472). That is right for a typed line. A spoken line is what the recogniser made of the
person's voice, and the recogniser can be wrong. "소리 꺼" misheard as "소리 커" would run, and
nothing asks first.

The on-device recogniser on macOS says how sure it was of each word of its final result
(`SFTranscriptionSegment.confidence`, from 0 to 1). The desk threw that away: the final words
reached the runtime as plain text, through a bridge event whose shape the spec closes
(`audio.heard`).

## Decision Drivers

* Nothing changes on the computer because of a word the recogniser all but guessed
* A spoken line the recogniser was sure of stays as quick as it is
* No change to the bridge or brain contracts
* Nothing the person said leaves the computer or stays on it longer than the turn needs

## Considered Options

* The core keeps the confidence of its own ear's final words and judges the line Eris gets
* Send the confidence to the runtime with `audio.heard`, and judge the line there
* Ask the person back about every unsure word, in the desk's own words
* Leave spoken lines as they are

## Decision Outcome

Chosen option: "the core keeps the confidence of its own ear's final words and judges the line Eris
gets". The core already hears both: the capture and the line Eris gets.

* `Recognition::finish_sure` gives the final words with each word's confidence. The macOS
  recogniser reads its final result's segments. A recogniser that cannot say (the local helper,
  the fake without `with_sure`) gives the words alone, never a made-up number.
* The core keeps the last 8 finals of the desk's own ear for 2 minutes (`heard_sure.rs`). It does
  not keep an app's capture, subtitles heard line by line, or a final that says nothing of how
  sure it was.
* When a line reaches the quick path, the core looks for a final it ends. The runtime may cut her
  own words off the front of a line (ADR 0610), so only the line's words count. Case, spaces and
  punctuation do not matter. The final is used once.
* When a word of that line is below `UNSURE` (0.35), nothing runs on the quick path: no memory
  line, no shortcut, no grammar, no decision model. The brain gets the line with a context fact,
  `desk.heard-unsure`, that names the unsure words. It asks the person in one short question
  before it changes anything because of them.
* A line that ends no final is not judged: a typed line, or a line from a recogniser that cannot
  say. It takes the quick path as before.
* For each spoken line it judges, the desk's log (channel `brain`) keeps how sure its least sure
  word was and how many words were unsure. It never keeps the words or the line.

`UNSURE` is 0.35, a low limit set before any measurement on a person's voice. Only words the
recogniser all but guessed send a line to the brain. `crates/desk-sys/examples/speech_names.rs`
now prints, for each limit from 0.2 to 0.8, how many wrong and right words fall below it. It needs
the Speech grant for its own bundle, which a person gives once. Run on this computer for this
change, it waited for that grant and was stopped. The person's own lines in the log are the other
source. The limit moves when either says so.

### Consequences

* Good, because a misheard command no longer runs as the person's act: the brain asks first.
* Good, because a spoken line heard sure is as quick as before, and a typed line is never judged.
* Good, because no contract changes, and the words stay in the core's memory for 2 minutes at
  most.
* Bad, because a line with an unsure word waits for the brain, a second or two, even when the
  recogniser was right.
* Bad, because the limit is not yet measured. Until it is, it may send too few lines to the brain,
  or too many.
* Neutral, because hands-free (ADR 0444) is unchanged. Its commands are the person's own keys,
  with their own question back for a near name (ADR 0696). An unsure word there is left for later.

## Pros and Cons of the Options

### Send the confidence to the runtime with `audio.heard`

* Good, because the runtime's answerers (approval yes, stop everything) could use it too.
* Bad, because `audio.heard` is closed in `specs/bridge`: a contract change, owned by the
  maintainers, for a rule the core can keep alone.

### Ask the person back about every unsure word, in the desk's own words

* Good, because no brain is needed.
* Bad, because the desk would need its own question and answer for every kind of line. The brain
  already asks, and knows what the line means.

### Leave spoken lines as they are

* Good, because nothing changes.
* Bad, because a misheard command keeps running with no question.

## More Information

The plan's eighth step: "Use the recogniser's own confidence and alternatives". The recogniser's
other readings of a line (its alternatives) are not used yet: the brain gets the unsure words, and
the person's answer settles them. The confidence never leaves the computer, and the log keeps no
words.
