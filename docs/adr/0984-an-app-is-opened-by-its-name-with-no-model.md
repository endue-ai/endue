---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# An app is opened by its name with no model

Amends [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md), where only an app that ran was opened
by the grammar, and [ADR 0899](0899-an-agent-acts-with-a-persons-whole-hand.md), where an installed app was found
by the names the system gives it.

Amended by [ADR 1001](1001-the-persons-agents-open-and-close-by-a-plain-line.md): one of the person's agents opens by its
name too, at the desk before an app of the computer's.

## Context and Problem Statement

"크롬 열어 줘" is the first thing a person says to something that works their computer. The grammar opened an app only
while it ran, and only by its name alone. A closed app, every app of the desk's own, "크롬을 열어 줘" and "크롬 앱 켜 줘"
went to her brain. One answer of a model takes 4.4 s there (the median on a Mac), and opening an app that is closed
takes two: one that opens it, one that says so.

The desk knows the names itself. macOS lists 214 installed apps in 12 ms.

How does an app open at once, whichever it is and however it is asked for, and never where something else was meant?

## Decision Drivers

* Nothing is asked of a model, and nothing leaves the computer
* A photo is not the Photos app, and music is not the window that plays it
* What the person may call an app, her brain may too

## Considered Options

* Look for just that name among the apps the desk knows
* Take the closest name, as a search for an installed app does
* Give the decision model the names of all apps to choose from

## Decision Outcome

Chosen option: "just that name". The closest name opens something for any word at all: a wrong app in front of the
person is worse than four seconds. The decision model takes a list of a few apps, not of 200 on every line.

* **What is said** (`desk_spoken::opens`). A line that opens, starts or launches something names it. The words around
  the name come off one at a time and the name as said is looked for first, as for a control (ADR 0900): an object
  marker, an article, "앱", "app", "브라우저". Case, spaces and punctuation do not matter.
* **Where it is looked for**: among the apps running, then the desk's own that open in a window, then the installed ones,
  then those the person added to the desk. Two apps of one name in one of these are the brain's to ask about, and so is
  a name nobody goes by.
* **A thing's name.** "사진 열어 줘" may ask for a photo, "음악 켜 줘" for some music, "포트 열어 줘" for a port. An app
  named after what one opens is not meant by "open", nor one named after what one starts by "start", unless the line
  says that it is an app. French, German and English say it with a missing article too: "open Photos".
* **The names.** One of the desk's own goes by its name and its window's title in all six languages. One of the
  computer's goes by what the system shows, its file's name and what its connector calls it, and `computer.apps.installed`
  gives her brain the same. macOS told the desk other apps' names in English, since the app has no language folder of its
  own: `CFBundleAllowMixedLocalizations` makes "계산기" the name of Calculator on a Korean Mac. The system's agents and
  programs that only work in the background are left out.
* **What runs** is `endue.computer.open` or `desk.apps.open`, as the person's own act. An app of the desk's that waits to
  be needed starts; one the person turned off does not.

### Consequences

* Good, because opening an app takes as long as the app does.
* Good, because "음악 켜 줘" no longer opens the window of Music on a Korean Mac. It did while Music ran.
* Bad, because the two lists of apps named after things are kept by hand (`core_quick_open.rs`). A new app of the desk's
  with such a name has to be added.
* Bad, because a name in other letters than the app's own ("피그마" for Figma) is known only where a connector gives it.
* Neutral, because macOS now also names folders and its own panels to the desk in the person's language.

### Confirmation

`crates/desk-spoken/src/opens.rs` (what a line names, in the six languages, and what is no such line),
`crates/desk-core/tests/open_by_name.rs` (each kind of app, the order between them, things, two of a name, helpers, a
computer that lists nothing, an app turned off), `crates/desk-core/tests/computer/reading.rs` (a connector's name),
`desktop/desk/shell/bundle/src/layout.rs` and `scripts/cef-package/macos-plists.test.mjs` (the bundle's key).
