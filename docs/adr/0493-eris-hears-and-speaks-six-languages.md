---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris hears and speaks the desk's six languages

Amends ADR 0458 (Eris's bullet: she heard and spoke Korean on a Korean desk and English on any other)
and ADR 0442 (the grammar's two languages). ADR 0406 stands: audio never leaves the computer.

## Context and Problem Statement

The desk reads six languages (ADR 0458). The spoken grammar (`desk-spoken`) knew Korean and English, a
reply in Japanese, Chinese, French or German was shown and not spoken, and the local voice's helper
says only Korean and English. How does a person whose desk is in one of the other four talk to her and
give spoken commands, and what does she speak with where the local voice lacks the language?

## Decision Drivers

* The same commands in every language, checked by one table, not by six lists that drift.
* People say short imperatives to an assistant; Japanese and Chinese recognisers set no spaces.
* No new download, model or service: the system's voice and recogniser are already on the computer.
* `specs/` is the maintainers': a wider wire type is their edit, and must not block the rest.

## Considered Options

1. A grammar file per language, the system's voice where the local voice lacks the language, and the
   bridge's hearing widened later by the spec.
2. Translate a heard line into English and parse that.
3. Wait until the local voice speaks all six before any of it ships.

## Decision Outcome

Chosen option: 1. Option 2 needs a model on the deterministic path, which ADR 0442 keeps without one.
Option 3 holds back the grammar and the voices the computer already has.

* **Grammar**: `desk_spoken::Lang` is `Ko`, `En`, `Ja`, `Zh`, `Fr` or `De` (`Lang::ALL`, `code`,
  `from_code`). Each has a file in `src/grammar/` with the same commands; a unit test compares their
  sets and `tests/grammar.rs` runs one table through all six. Japanese uses plain forms
  (スラックを開いて), Chinese puts the verb first (打开 Slack), French says tu-imperatives and the Mac's
  menu words for editing (ouvre Safari, copier), German du-imperatives and infinitives (öffne Safari,
  Safari öffnen).
* **Reading**: lines match with or without spaces; CJK punctuation, « », „ “ and hyphens only set words
  apart. Numbers are read from characters (十四, 二百零三) and words (quatorze, quatre-vingt-dix-neuf,
  vierzehn, zweihundertdrei). Each language names its modifier keys (コマンド, 命令键, commande, Befehl,
  Strg) beside the English ones, and a Japanese or Chinese chord may be said unspaced.
* **Her name**: the Latin "Eris" in every language, and what a recogniser writes for it (에리스, エリス,
  艾瑞斯, 厄里斯). The always-on wake word is ED-20's (#1120), not part of this.
* **Speaking**: in all six. The local voice where its helper has the language (Korean and English); the
  system's voice otherwise (`say` with a male voice first, `desk-voice`; the page's speech synthesis
  in a plain page). The local voice is offered and warmed only where it has the language.
* **Hearing**: the page's own recognition listens in each language's locale. The bridge's hearing
  (`audio.capture`'s `transcribe`, `voice.hear`, `voice.mode`) takes `AudioLang`, which
  `specs/bridge/v0/audio.schema.json` defines as `ko` or `en`; `spokenLanguage` stays the language the
  bridge carries, English on the other four, until the spec widens.

### Consequences

* Good: a Japanese, Chinese, French or German desk hears her reply aloud, and its spoken commands exist
  and are tested, so widening the wire lights them up without new grammar.
* Good: a new command is a row in six files, and a test names the language that lacks it.
* Bad: on the desk itself, hands-free hearing in the four new languages waits for the follow-up below.
* Bad: the system's voices differ from her own, so her voice changes with the language.

## More Information

The follow-up, outside this change's scope (#1127):

* `specs/bridge/v0/audio.schema.json`: `AudioLang` gains `ja`, `zh`, `fr`, `de`; `just codegen`.
* `crates/desk-core/src/core_voice.rs` and `core_audio.rs`: map each to `desk_spoken::Lang::from_code`.
* `crates/desk-sys/src/speech/macos.rs`: the recogniser's locales (`ja-JP`, `zh-CN`, `fr-FR`, `de-DE`).
* `packages/bridge/src/messages.ts`: `HEARD` names all six.
* `scripts/eris-voice/speaker.m`: the helper's languages, then `desk-voice`'s `LOCAL` and the runtime's.
* `specs/runtime/v0/eris-voice.md`, lines 6-8: she hears and speaks the desk's language.

Tests: `crates/desk-spoken/tests/{grammar,connector}.rs`, `crates/desk-voice` unit tests,
`packages/runtime/src/eris/{mouth,talk,talk.handsfree,local-voice,ear-capture}.test.ts`,
`packages/bridge/src/messages.test.ts`. By hand: `docs/qa/eris-six-languages.md`.

Note, 2026-12-11: the bridge's part of the follow-up landed (#1180). `AudioLang` is `ko`, `en`, `ja`,
`zh`, `fr` or `de`; `spokenLanguage` carries the desk's own language; the core maps each to
`desk_spoken::Lang` and hears it in the recogniser's locale (`desk_sys::speech::locale`: `ja-JP`,
`zh-CN`, `fr-FR`, `de-DE`, whisper's own codes off macOS), so hands-free and click-to-talk hear the
desk's language on the desk itself, on this computer as before (ADR 0406). A Mac without on-device
recognition for that language answers `unsupported` and opens the talk line. The local voice's helper
(`scripts/eris-voice/speaker.m`) still speaks Korean and English only.
