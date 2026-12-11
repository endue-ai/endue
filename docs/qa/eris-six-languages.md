# Eris in the desk's six languages, by hand

What the tests cannot hear: a real voice on a real computer (ADR 0493). The grammar, numbers, keys
and routing run without a microphone in `cargo test -p desk-spoken`; this page is for the voices
and recognisers of each OS. Mark each line with the date, the OS and its version.

## Before

* A build of the desk with this change, and the OS's voices for Japanese, Chinese (China), French
  and German installed (macOS: System Settings › Accessibility › Spoken Content › System Voice ›
  Manage Voices; Windows: Settings › Time & language › Speech).
* Settings › General › Language set to each language in turn. Eris's voice on in her profile.

## Speaking (macOS)

For each of ja, zh, fr and de:

* [ ] Type a line to Eris. Her reply is shown and said aloud in the desk's language.
* [ ] The voice is a male one where installed (Otoya, Li-mu, Thomas, Markus), else the default.
* [ ] No question offers the local voice download in that language.
* [ ] Escape stops her voice at once.
* [ ] Switch to Korean, then English: the local voice speaks again when it was chosen, and its
  offer comes back while it was never answered.

## Speaking (Windows, the page's speech synthesis)

* [ ] As above, with Microsoft Ichiro, Kangkang, Paul and Stefan where installed.

## Hearing in a plain page (Chrome, `just dev` in a browser)

* [ ] Click Eris on a Japanese desk and say 「今日の予定は？」. The words appear under her in
  Japanese and she answers in Japanese.
* [ ] The same in Chinese, French and German.

## Hearing on the desk (until `AudioLang` widens)

* [ ] On a Japanese desk, hands-free hears English as before: English commands work as on an
  English desk. Once the spec follow-up in ADR 0493 lands, repeat the hands-free checks in each
  language with the lines of `crates/desk-spoken/tests/grammar.rs`.

## Audio stays here (ADR 0406)

* [ ] With the network off, every check above that speaks still speaks.
