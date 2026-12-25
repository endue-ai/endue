---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# An app goes by what people call it

Amends [ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md), where an app had the names the system, its file
and its connector give it, and one of the desk's own its titles.

## Context and Problem Statement

"포토샵 열어 줘" took two answers of a model, some 9 s. The app is called "Adobe Photoshop 2026" on every Mac, whatever
language the Mac speaks, and only 22 apps have a connector that gives more names. The same goes for "디스코드", "파이어폭스",
"フォトショップを開いて", and "계산기" on a Mac that speaks English.

"커서" is what people call Cursor, and it is the text cursor. "라인" is LINE and a line, "롤" a game and a roll.

How does an app answer to what people call it, with nothing asked of a model, and no other word open it?

## Decision Drivers

* Only just that name opens an app, as ADR 0984 has it: nothing that is nearly one
* A word that means something else too is an app's only where the line can mean nothing else
* What finds an app finds it by the same names: a line that opens it, one that names it to act there, one said
  hands-free, and her brain's search
* A new year's version needs no new line

## Considered Options

* A list of what people call the apps they use most
* Write each name in the letters of the other language by rule, and take what sounds the same
* A connector for each app
* Ask the decision model which of the installed apps is meant

## Decision Outcome

Chosen option: "a list". By sound "포토샵" is near "Photoshop", but "애펙" is not near "After Effects", nor "한글" to "Hancom
Office HWP", and what is only near opens something wrong. A connector says how an app is worked, and 240 that only say a
name would hide the 22 that do. The decision model would have to be sent what is installed.

* **The list** is `crates/desk-spoken/src/apps/known.txt`, 242 apps: what each is called in the languages it has a name
  in, and what people say for it. An app that has any of these names goes by all of them. So "Calculator" goes by
  "계산기", and "계산기" by "Taschenrechner". An app whose name is a site's ("Discord", "Figma") goes by the site's names
  (ADR 0987), which are in one place only.
* **A version** at the end of an app's own name does not count: "Adobe Photoshop 2026", "GIMP-2.10". The number of
  "Fusion 360" does, for the list has it.
* **What is another app's own name is left to that app.** Beside "Xcode", "Xcode 16" is not meant by "엑스코드".
  "Acrobat" is what two apps are called. With both there, it is the brain's to ask about, as any two of a name are.
* **A word that means something else too** stands apart in the list. It names the app where a line does nothing but open
  one ("커서 켜 줘", "라인 앱 열어 줘"), and only where such an app is there. Anywhere else it is no name of it: "커서 왼쪽으로"
  moves no window of Cursor's, and the decision model is not told of Cursor for "커서가 안 보여".
* **Who uses them** (`desk_spoken::nicknamed`): the running apps a line may name, the installed ones, the desk's own and
  those the person added, `computer.apps.installed` for her brain, and the hands-free grammar. That one asks back about a
  word near an app's name, and does so only for the names it had: "키보드" is as near "키노트" as a slip of it, and "블로그" as
  near "클로드".
* **Hangul in parts.** A Mac may write a file's name with each letter in its parts, so that "알집" and the app's own name
  were different text. They are put together before names are compared.

### Consequences

* Good, because opening one of them takes as long as the app does, and so does "디스코드에서 스크롤 내려 줘".
* Good, because it works on a Mac of any language and for a person who speaks another one.
* Bad, because the list is kept by hand. An app that is not in it opens by its own name, as before, or takes the brain.
* Bad, because the desk's own Docker is opened by "도커 열어 줘" although Docker Desktop is there. "도커 켜 줘" and "도커
  데스크톱 열어 줘" open that one. It is the order of ADR 0984.
* Neutral, because a line is read some 0.3 ms longer with 20 apps running, and the names of 214 installed apps take 1 ms
  to add, beside the 12 ms it takes to list them.

### Confirmation

`crates/desk-spoken/src/apps.rs` (the list reads, no name is two apps' but Acrobat and Lightroom, none is a connector's or
a site's; versions, another app's own name, words that mean something else, a word near a name), `src/opens.rs` (such a
word where it is opened),
`crates/desk-core/tests/open_by_name.rs` (two versions of an app, a computer that speaks English, a name in parts, two
apps of a name, the desk's own and an added one), `tests/everyday_line/acts.rs` and `tests/page_line.rs` (an act and a page in
an app called so), `tests/computer/reading.rs` (the brain's search), `crates/desk-handsfree/tests/unsure.rs`.
