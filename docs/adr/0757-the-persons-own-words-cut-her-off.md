---
status: accepted
date: 2026-12-14
decision-makers: Team endue
---

# The person's own words cut her off, not only a cut-in word

## Context and Problem Statement

ADR 0610 lets the person cut in while her voice plays through the desk, but only with a cut-in word
("잠깐", "아니", "멈춰", "wait", "no", "stop" and the other four languages) among the first three
words. People talk over an assistant the way they talk over a person: they just say the next thing
("오늘 날씨 알려 줘"). On a Mac that read as "she cannot be interrupted at all". The words are
heard on the device already (the echo ear), with her voice taken out and a near-voice gate.

## Decision Drivers

* Whatever the person says to her stops her, within 300 ms of the words, and is answered
* "응", "그래", "yeah" said while she speaks are listening, not interrupting
* Her own voice left in the microphone, music and a far TV still never stop her
* Nothing leaves the computer before the cut (ADR 0406), and no new contract

## Considered Options

* Keep cut-in words only, and teach the person to say "잠깐"
* Any near voice cuts her, words or not
* Two words of the person's own cut her, past words that only say they listen and her line's words

## Decision Outcome

Chosen option: "two words of the person's own", because words, not sound, tell a person talking to
her from a cough, a laugh or a "응", and two words come within about a second of their first.

* The core's cut-in ear (`core_audio/cut_in.rs`) keeps, while the near-voice gate stays open, how
  many words came before the near voice began. Words since then cut her when two of them (four
  characters in Japanese and Chinese, which do not space words) are neither fillers of the language
  ("응", "네", "그래"; "yeah", "okay", "mhm"; and the other four) nor mostly words her own line says.
* A cut-in word among the first three still cuts at once, and is still left out of the next line.
* `audio.played` `cut` keeps its shape: `heard` is what to leave out of the next line, up to and with
  a cut-in, or the words before the near voice began (most often none). The runtime (`barge.ts`)
  already leaves out exactly those, so all of the person's words are the line she answers.
* Cutting her while she works (ADR 0612) keeps its cut-in words: speaking while she works is a new
  request (ADR 0728), not a stop.

### Consequences

* Good, because "내일 일정 알려 줘" over a long answer stops her and is answered, as with a person.
* Good, because the recorded-room tests hold the same limits as ADR 0610: 300 ms, and no cut from
  her voice, music or a far TV, now also when the recogniser mishears a whole line over her.
* Bad, because a person near the microphone talking to someone else for two words stops her; the
  near-voice gate (12 dB over the room and above -35 dBFS) is the only thing between.
* Bad, because the fillers are a short list per language, and a long "음, 그러니까" still cuts her.
* Neutral: the desk's own voices still play outside the core, so this applies to her endue AI voice
  until they play through `audio.play` too.

## More Information

Issue #1478. Amended by ADR 0853: two words of the person's own, not one beside one of hers, and
her latest lines' words, however they were heard, are hers. Amended by ADR 0879: with the person's
voice learned, words of a voice the speaker model tells is another's do not cut her. Amended by ADR
0886: the person's voice that holds 400 ms cuts her before any word, so listening words held that
long cut her too. Amends ADR 0610
(which words cut her). Builds on ADR 0406 (words on the device) and ADR 0612 (cut-in words while she
works). Real rooms and voices: `docs/qa/eris-cut-in.md`.
