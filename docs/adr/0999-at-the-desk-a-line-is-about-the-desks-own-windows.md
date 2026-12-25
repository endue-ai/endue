---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# At the desk a line is about the desk's own windows, and is done with no model

Builds on [ADR 0985](0985-a-small-act-asked-for-in-everyday-words-runs-with-no-model.md) (a small act in everyday
words), [ADR 0992](0992-a-line-that-asks-for-several-plain-things-is-done-with-no-model.md) (several things in one
line) and [ADR 0269](0269-agents-control-every-window-in-pixels-through-desk-commands.md) (the desk's window commands).

Amended by [ADR 1001](1001-the-persons-agents-open-and-close-by-a-plain-line.md): two acts more, which open and close the
windows of the person's agents.

## Context and Problem Statement

"화면 바둑판으로 만들어", "창 다 닫아 줘", "브라우저 오른쪽으로 옮겨 줘", "next desktop": to someone at the desk, what is in
front of them is its own windows. Each of these is one command of the desk's that takes milliseconds. Yet ADR 0985 reads
its words for the windows of other apps alone and names the gap itself: with the desk in front, "새 탭 열어 줘" is the
brain's. That is two answers of some 4.4 seconds, and to close five windows it is five calls.

How does the desk know which of its windows a line means, and when may it act without asking anybody?

## Decision Drivers

* As fast as the command itself, beside any brain and with none signed in
* A wrong window closed is worse than a slow answer: what may mean two things is not done
* A line is said the same at the desk and in Chrome: "창 닫아 줘"
* The question that the decision model was scored on stays as it is

## Considered Options

* A table of the desk's own acts beside the catalogue, asked for in the same words, done where the desk that came with
  the line says
* More rows in the catalogue
* The decision model picks one of the desk's commands
* The brain closes and moves windows with fewer answers

## Decision Outcome

Chosen option: "a table of the desk's own acts". The question to the decision model is made of every row of the
catalogue, and how sure an answer must be is measured on that question (ADR 0472): with more rows it would have to be
measured again before the model may be asked. A model also costs a network and up to 0.6 s for words that can mean one
thing here. Fewer answers of the brain are still answers.

* **What can be asked for** (`crates/desk-intent/ours.json`). 31 acts, each with the desk's command and its arguments,
  the acts in another app whose words ask for it as well, what must be there first, and what Eris says. The words are
  those of ADR 0985, and 14 acts more in the same lists: a new window, its own size again, all windows in a grid, in a
  cascade, tidied, as they were, one alone, all closed, all but one closed, the last one opened again, and the next,
  the previous, a numbered and a new desktop.
* **When.** While the desk is in front, for a line that came with the desk as the person sees it. One from a phone or
  the messenger comes from afar: its windows are not in sight, and nothing of this is read.
* **Which window** (`core_ours_seen.rs`). The one that the line names, by its app's name, or by its title where it has
  one tab. Else the one that the line is about (ADR 0407), else the one in use, else the only one there is. A name that
  a window of the desk's goes by is that window's before it is a running app's: with the desk's Notes in sight, "메모
  닫아 줘" is not about the Mac's. A window on another desktop is gone to, and nothing else is done with it from here.
* **What there is nothing for is told at once**: "이 데스크톱에는 열린 창이 없어요.", "데스크톱이 하나뿐이에요.", "최근에 닫은
  창이 없어요." The desk that came with the line says so, and no command has to fail first. Where arranging does
  nothing, she says the reason that the command gives.
* **What stays the brain's**, because the words alone do not say what is meant: two windows of one name, or none in
  use; "메모 닫아 줘" with three tabs in it; a name that is a thing's too ("네트워크 꺼 줘", or "타이머 꺼 줘" with a note
  called that); all windows, while one is out in a window of the computer's or the line is said to be about some; a page
  while two windows show the browser; an answer to what she just asked; an act that the desk has no command for.
* **Whose act it is.** The person's own, as the key or the button for it: nobody is asked for a permission, and a
  window with unsaved changes asks what it asks them. One that they keep open is said to be open still.
* **Several things in one line** (`core_several_ours.rs`): "메모 왼쪽에 놓고 브라우저 오른쪽에 놔 줘". What the desk told of
  itself holds for the first thing. The next one is done in the window that the one before was done in, or in the one
  it opened. After a window closed or another desktop came, nobody can tell which window is in use, and a part that
  needs to know leaves the whole line to the brain, before anything is done.
* **What the decision model picks** for another app's window is done in the desk's window in use as well. It is told of
  no window, so a line that names one which is not in use is the brain's.
* **One new command**, `desk.windows.close-all`, for Eris's brain too. It closes the windows of the desktop in front but
  for those it is told to leave, and those with unsaved changes last, for they ask first and hold up no other.

### Consequences

* Good, because such a line costs what its command costs. The words of a language are read once, with its first line (54
  ms in Korean); after that a line takes some 20 µs more.
* Good, because each act of the table also works beside others in one line, and in all six languages.
* Good, because the brain closes five windows with one call.
* Bad, because the words are kept by hand, as those of ADR 0985 are.
* Bad, because a line in Notes of the Mac's behind the desk has to say so ("맥 메모"), and is the brain's then.
* Neutral, because the decision model is not asked about what only the desk does. It can be, once it is scored with it.
* Neutral, because three things are left out: the spread of all windows and the overview of the desktops, which one key
  turns on and off while the desk does not tell which it is, and "창 원래대로", which may be one window's size or the
  place of all.

### Confirmation

`crates/desk-core/tests/desk_line.rs`: `acts` (each act on the window in use, a named one and all of them, in six
languages), `told` (what there is nothing for, an unsaved window that stays, why a command did nothing), `handed` (what
is the brain's), `several`, `decided` (what the decision model picked); `crates/desk-intent/tests/ours.rs` (one command
for each act, words in every language, the browser's commands as its app declares them);
`packages/runtime/src/arrange/ours.test.ts` (the desk has each command, and it takes these arguments), `close-all.test.ts`;
`crates/desk-spoken/src/everyday/windows.rs` (what is said for each, and what is none).
