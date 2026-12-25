---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# A held voice cuts her, each cut-in decision is logged, and a lone stop ends her work

Amends [ADR 0757](0757-the-persons-own-words-cut-her-off.md) (only words cut her) and
[ADR 0612](0612-she-can-be-stopped-while-she-works-and-picked-up-again.md) (only a cut-in word stops
her work).
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): "don't"
("하지 마") alone is a stop too, and a line that says to keep off the mouse ends what she does on the computer.

## Context and Problem Statement

On a Mac the person said cutting in "does not take". Over her voice, only words cut her (ADR 0757):
a cut-in word among the first three, or two words of the person's own. The words wait on the
recogniser, which gives its first words some time after the person starts, and a word misheard as a
filler or as hers waits for the next. Nothing said why a cut did not happen: the ear decided in
silence. While she works, "그만" alone went to the task control, which stops one task or asks which
of several, so "그만" or "취소" did not simply stop what she was doing. How does the person stop her
at once, without her own voice, a cough or the keys cutting her, and how does anyone see why a cut
did or did not happen?

## Decision Drivers

* The person's voice cuts her before any word is recognised, within about half a second.
* Her own voice left in the microphone, coughs, keys typed near the microphone, a short "응", music
  and a far TV still never cut her (ADR 0610, ADR 0853).
* Each decision can be read afterwards, and the log holds no word and no sound (ADR 0406).
* While she works, a whole line of "그만", "취소" or "됐어" stops everything, as "다 멈춰" does; a
  sentence that only contains the word is a request, as before (ADR 0728).

## Considered Options

* A voice that holds: the near voice cuts her once its voiced frames hold 400 ms, measured on the
  frames the canceller cleaned (`HOLD_MS`).
* Any near voice cuts her as soon as the gate opens.
* Keep words only, and make the recogniser faster.

## Decision Outcome

Chosen: a voice that holds, because it cuts before the words without the gate's first frame being
enough: a cough, a click or a "응" opens the gate for less than 400 ms.

* `core_audio/cut_in/held.rs` counts a cleaned 20 ms frame when the near-voice gate is open on it,
  it is voiced (its periodicity at 8 kHz, lags for 70 to 400 Hz, is at least 0.5: a voice is
  periodic, a cough, a click and a breath are not), and the canceller took clearly less out of it
  than it takes out of her voice alone. What it takes out of her voice alone is learned from the
  frames the gate stays shut on while the microphone hears her (25 dB until then); a frame with
  15 dB less taken out, and never under 10 dB, is the person's. A run of counted frames goes on over
  pauses of up to 100 ms and holds once it spans more than 400 ms with at least half of it voiced.
* A run that holds cuts her line once, with `heard` empty: the person's words that follow are all
  the next line. The run settles there; a new run after a pause can cut a later line.
* With a voice learned, the speaker check of ADR 0879 still decides first: the hold waits until the
  check can tell (a second of the near voice), and another's voice does not cut her.
* Every decision of the cut-in ear goes to the desk's log, channel `audio` at debug: "cut-in: cut
  her (voice held)" or "cut-in: did not cut her (listening or her words)", with the gate, the
  person's word count, her line's word count, whether it cut and the reason. No word, no sample.
* While a task of hers is open, a whole line of a stop word stops everything, as "다 멈춰" does:
  "그만", "취소", "됐어" with their polite endings ("그만해요", "취소해 주세요", "됐습니다"), and
  "stop", "cancel", "never mind", "enough"; "やめて", "キャンセル", "もういい"; "停", "取消", "算了";
  "arrête", "annule", "laisse tomber", "ça suffit"; "stopp", "abbrechen", "lass gut sein", "genug".
  Punctuation and spaces aside, the line is the word, nothing more. The ear while she works takes it
  as an aside, and the voice cut keeps it whole, so it reaches the stop.
* After a voice cut, a cut-in word that leads the next line ("잠깐, 내일 일정") is left out of it.

### Consequences

* Good, because the person's voice over hers cuts her 480 to 680 ms after it began in the room tests
  (Korean and English, three loudnesses, also before the canceller heard a line of hers), where words
  alone waited for the recogniser.
* Good, because her line alone, coughs, keys typed, coughs and keys together, a 300 ms "응", a
  380 ms sound, music and a far TV do not cut her, and her first line does not cut itself.
* Good, because the log says why each cut happened or did not, without the words.
* Bad, because a "응, 그래, 맞아" held for more than 400 ms now cuts her, where ADR 0757 kept such
  listening words; a backchannel that long is taken as the person taking the turn.
* Bad, because with the person's voice learned, the cut waits for the speaker check, about a second.
* Neutral: "그만" with no task open goes on as before; the voice hold needs the echo ear (a capture
  with `echo` and words, the runtime's), so an app's capture never cuts her.

### Confirmation

`crates/desk-core/src/core_audio/cut_in/held_tests.rs` (periodicity, the hold at 400 ms, a pause of
100 ms, what the canceller takes out learned), `cut_in/decision.rs` (counts and a reason only),
`crates/desk-core/tests/audio_cut_held.rs` (the room: voices cut, the rest does not, the log line),
`audio_cut_in.rs` (words over a short near sound), and in the runtime `stop-word.test.ts`,
`work-ear.test.ts` and `talk.barge.test.ts`. Real rooms by hand: `docs/qa/eris-cut-in.md` rows 26
to 29.

## More Information

Builds on ADR 0610 (the echo ear), ADR 0620 (stop everything), ADR 0853 (her own voice is not the
person's) and ADR 0879 (whose voice).
