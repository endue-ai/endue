---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris hears the person's own words, and asks back when a line almost says one

## Context and Problem Statement

The words a person says to Eris most are the ones a recogniser knows least: their agents' names
(Seed, Muse), project folders (Kairos), people in their contacts, their shortcut phrases ("영화
모드"). The on-device recognisers heard them as something near ("시드", "무즈", "슬렉"), and the
spoken grammar either ran nothing or guessed. How does Eris hear those words without a model of her
own, and what does she do with a line that almost says one? (#1318)

## Decision Drivers

* The person's words reach every recogniser that can take them, gathered fresh, never sent anywhere
* A near miss gets one short question with at most two choices, answered in words, not buttons
* What the person picks is kept for that wording, so the same question never comes twice
* The person adds words themselves: in Settings, or by saying "그건 X라고 해" after a line
* No model is trained, and no audio or word leaves the computer

## Considered Options

* Hints to the recognisers plus a question back from the hands-free session (chosen)
* Hints alone, and let the grammar or Eris's brain make sense of the rest
* Correct every near word silently to the nearest known word

## Decision Outcome

Chosen option: hints plus a question back, because hints alone still leave more than a quarter of
the names misheard (see the measurement below), and a silent correction picks wrong between two near
names (Seed, Sid) with no way for the person to see or fix it.

* **Words** (desk-core `spoken_words.rs`). For every transcribing capture the desk's own ear (the
  runtime, not an app, never the wake word) starts, the core gathers, in this order: the words in
  `desk.eris.words`, what a pick or "그건 X라고 해" taught (`Word` lessons), endue agents' names as
  `studio.agents.list` last listed them, init.yaml's and local agents' names, the chosen shortcuts'
  names and phrases, taught phrases (`Phrase` lessons, and the protocols' phrases of ADR 0622), the project folders agents run in,
  running apps and synced contacts (only once the person connected Contacts). Each once, at most 40
  characters, 400 in all.
* **Recognisers** (desk-sys `Recogniser::start_with`). macOS: `SFSpeechRecognitionRequest
  .contextualStrings`, the first 100 (Apple's limit), on-device as before. Windows and Linux:
  whisper.cpp's `--prompt`, whole words up to 200 characters. A recogniser without hints starts as
  before. endue AI's cloud ear (ADR 0515) gets none: the words stay on this computer.
* **Question back** (desk-spoken `unsure.rs`, desk-handsfree). A final line is first put right with
  what was taught. If it is still not a command, the session looks for a near miss: the whole line
  within one sound in six of a grammar phrase or a taught or shortcut phrase, or a word where a name goes
  (before 한테/에게/랑/께…, after ask/tell/call…, a first word before a comma) near one or two of the
  person's names. Near is Hangul jamo distance within a third of the sounds, or the same consonant
  skeleton across scripts (시드 ≈ Seed, 슬렉 ≈ Slack). She asks "Seed요, Sid요?", lists the two on the
  HUD, and hears the answer: "첫 번째", "Seed요", "응" for one choice, "둘 다 아니야" keeps the line as
  said. The pick is kept as a `Word` lesson (heard → meant), so the next "시드한테…" goes straight
  through; "아니" keeps the wording as itself, and it is not asked again.
* **"그건 X라고 해"** (and "I meant X", in each of the six languages) takes the word of the line
  before nearest to X, or X itself when none is near, and keeps it; she says "기억할게요: 무즈 →
  Muse".
* **Spec.** `VoiceHearResult` gets an optional `say` (at most 200): the question she says aloud
  before she listens again; `line` shows it with mark `asking`. The runtime speaks it as her reply,
  and her ear opens for the answer: at once where the end of a line opens it, in the follow-up window
  (ADR 0601) where her name does.
* **Settings › Eris voice › Your words.** One comma separated line, kept as the list
  `desk.eris.words`, at most 100 words.

### Measurement

`cargo run -p desk-sys --features speech --example speech_names -- ko|en` on macOS synthesises
lines with `say` (Yuna, Samantha) that carry the person's words, feeds them to `SFSpeechRecognizer`
on-device, once without hints and once with the words of the example's desk, and counts names missed
and word errors. Synthetic voices are cleaner than a person in a room, so the numbers show the
direction, not what a person will see.

Run on 2026-12-12 on a Mac (Apple silicon, Rust 1.99), 20 Korean and 12 English lines, the
example's own words (Seed, Tin, Muse, three people, Kairos, endue, Orbis, Aurora, Slack, Notion,
Figma, "영화 모드"):

| | Names missed, no words | Names missed, with words | Word errors, no words | Word errors, with words |
| --- | --- | --- | --- | --- |
| Korean (Yuna) | 16/23 (69.6%) | 12/23 (52.2%) | 38/79 (48.1%) | 38/79 (48.1%) |
| English (Samantha) | 7/14 (50.0%) | 4/14 (28.6%) | 9/55 (16.4%) | 4/55 (7.3%) |

The hints help where the recogniser can write the name as it is spelt: 노션 became "Notion",
카이로스 "Kairos", 에리스 히어링 "Eris-hearing", "Orvis" "Orbis". Run through the question back,
the lines still missed with words give one more name in English ("Call ZNIN Lee" asks "Seoyeon?",
3/14 then) and none in Korean: there the recogniser drops a Latin-spelt name said in Korean
(시드한테 → "한테", "틴," → nothing) or turns it into another word (뮤즈 → 뉴진, 피그마 → 피곤하다),
which no sound distance reaches. The person adding the Hangul spelling (시드, 뮤즈) as their own word
is the way for now; writing the person's names in Hangul for a Korean recogniser is a follow-up.

### Consequences

* Good, because a name heard wrong once is asked about once and then heard right, with no model.
* Good, because the person sees and changes their words in one row, and nothing leaves the computer.
* Bad, because a question back costs a turn: a line that was right but sounds near two names (a
  person called Sid and an agent called Seed) is asked about until the person picks once.
* Bad, because hints bias a recogniser: a common word near a hinted name can be heard as the name;
  the question back and "그건 X라고 해" are how the person puts it right.
* Bad, because the cloud ear gets no words, so with endue AI's ear on, only the question back and the
  taught corrections help.
* Bad, because a name spelt in Latin letters and said in Korean is often not heard at all by the
  Korean recogniser, hints or not, until the person adds its Hangul spelling.
* Neutral: name spots are Korean and English only; other languages get hints and command near misses.

## More Information

Issue #1318, part of epic #1289. Builds on ADR 0444 (hands-free use), ADR 0406 (words from a
capture), ADR 0546 (the local hearing model), ADR 0601 (follow-up window) and ADR 0640 (shortcut
phrases).

ADR 0876 adds the recogniser's own confidence: a line for Eris with a word it was unsure of runs
nothing without the brain, which asks back about that word.
