---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A small act asked for in everyday words runs with no model

Builds on [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (a short line takes the
cheapest path first), [ADR 0977](0977-a-line-that-only-presses-something-goes-without-the-brain.md) (a press is
Eris's act) and [ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md) (an app opens by its name).

Amended by [ADR 0999](0999-at-the-desk-a-line-is-about-the-desks-own-windows.md): while the person is at the desk, the
same words are about the desk's own windows.
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): a scroll leaves
its app where it stands while some of the app's window shows.

## Context and Problem Statement

"새 탭 열어 줘", "뒤로 가 줘", "스크롤 내려 줘", "저장해 줘", "화면 캡처해 줘": most of what a person asks of something that
works their computer is as small as this. The desk has a command for each, and yet of 79 such lines in Korean
some 60 went to Eris's brain, which takes two answers of some 4.4 seconds to run the command and say so. The
grammar the quick path reads with is the one hands-free use hears all day (ADR 0444): terse on purpose, one line
for each command. It knows "새 탭" and not "새 탭 하나 열어 줘".

How does such a line run at once, however it is put, while a wrong act stays worse than a slow one?

## Decision Drivers

* Nothing is asked of a model, and nothing leaves the computer
* "닫아 줘" may be a tab, a window, an app or a card on the desk: what may mean two things is no small act
* What is done by hand in another app costs what it costs there, and asks as it asks there
* Someone who speaks the language can read what is understood, and add to it

## Considered Options

* The ways to ask, written down whole in each language, each for a row of the catalogue
* More phrases in hands-free's grammar
* The decision model reads every line
* A small model on the computer

## Decision Outcome

Chosen option: "the ways to ask, written down whole". Hands-free hears a television too, and "다음 곡 틀어" must not
be a command there; said to Eris it can be nothing else. The decision model needs a sign-in, a network and up to
0.6 s, and picks what the lists do not have. A model on the computer would have to be scored in six languages
to be as sure as a line that fits.

* **What is read** (`desk_spoken::everyday`, `everyday/ko.txt` and its neighbours): 40 acts in the desk's six
  languages. A line of a list is a row of the catalogue and the words that ask for it, with choices, an app's name
  or a number in them. What the person says has to fit from end to end. Only request words ("줄래?", "please") and
  words that say nothing ("에리스", "좀", "now") come off first. "저장하고 닫아 줘", "탭 다 닫아 줘", "저장했어?" and
  "취소해 줘" fit nothing.
* **Whose act it is.** What the whole computer does (the volume, Wi-Fi, a screenshot, the next song, placing a
  window) stays the person's own, as a key they press. A tab, a page, a window, the clipboard and quitting an app
  are hers, as a press is: the rows say `hers`, and `core_hers.rs` makes both. The approval level the person
  gave her, the record and "멈춰" hold for them.
* **Which app**: the running one that the line names, or the one in front. Never the desk's own windows, nor an app
  that the person keeps to themselves. The command gets the process that was looked at, not its name.
* **What the words do not say is looked up** (`core_everyday.rs`), and where it is not sure the brain hears the
  line. ⌘S and ⌘A in a page are the page's. An app gets the chord for back, reload or a tab only where it is a
  browser or its connector names one: ⌘R answers a mail in Mail. "크롬 닫아 줘" closes its window where it shows just
  one. The Finder does not quit. With a call in front, mute is the microphone's. A line that shares a word with
  what she just asked ("저장할까요?") is an answer.
* **What she says is what came of it**: a window or an app is closed once it is gone, which is waited for 2 s, for
  it may ask whether to save; a copy is made once the clipboard moved; a page that does not move is at its end.
* **What came to nothing** goes to the brain with what was tried, as of a press. So does what this computer has no
  way for: a Mac cannot switch Bluetooth, and the brain opens its settings.
* **The decision model may pick each of them**, 22 rows more, for words the lists do not have.
* **`keys` and `scroll` of the computer app take an app**, which comes forward first, and `scroll` goes `to` the
  top or the bottom in one call. The brain has both too.

### Consequences

* Good, because such a line costs the act alone, beside any brain and with none signed in.
* Good, because a line that fits no list costs nothing: it goes where it went.
* Bad, because the lists are kept by hand in six languages. A way to ask that is missing takes the old time.
* Bad, because with the desk itself in front "새 탭 열어 줘" is still the brain's. What is typed to her is typed
  there, and has to name the app: "크롬에서 새 탭 열어 줘".
* Bad, because the brain's session does not know of these acts in the next turn, as of every quick line.
* Neutral, because the question to the decision model changed with the rows, so it is scored as it is now. Until
  then it answers in no language.

### Confirmation

`crates/desk-spoken/src/everyday/tests.rs` (every way in every list asks for the act it stands under, the six lists
have the same acts, lines as people put them, and what is none), `asked.rs` (what is an answer),
`crates/desk-core/tests/everyday_line.rs` (whose act it is, which app, what is said, what is the brain's),
`crates/desk-core/src/core_everyday.rs` (the lists and hands-free's grammar never disagree),
`apps/computer/tests/forward.test.ts` (the app a scroll or a key is for, the end of a page),
`crates/desk-intent/tests/catalogue.rs` (each row against the schema of its command).
