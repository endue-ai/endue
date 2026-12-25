---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# An empty file window offers the files its app opened lately

Builds on [ADR 0045](0045-files-open-in-one-app-per-activity.md) (one app opens a kind of file, the
desk keeps the recent list) and [ADR 0131](0131-opening-a-file-the-person-chose-grants-its-opener-the-folder.md)
(opening a file the person chose grants its opener the folder).

## Context and Problem Statement

Docs, Sheets, Slides, Reader, Images, Player, Archives and Data open with no file in them. Their
window showed one sentence and an "Open a file…" button (Reader not even the button), so a person who
had worked on a spreadsheet yesterday had to find it again through a picker. The desk already keeps
every file a person opened, by app (`desk.files.recent`), but only the palette and agents read it.
Nothing in the empty window said that a file can be dropped on the desk or asked of Eris either.

## Decision Drivers

* The file a person worked on last is one press away when the app opens empty
* An app learns no more about the person's files than it already opened itself
* No folder is read for this: no new prompt from the operating system on first open
* One shared piece of UI, so the eight apps (and community apps) look and behave alike
* Words in the desk's language, from each app's own catalog

## Considered Options

* A desk command answering the caller's own part of the recent list, and an SDK helper that draws it
  under the app's empty state
* Look for files of the app's kinds in Documents, Downloads and the Desktop (the first mock-up)
* Each app keeps its own recent list in its store

## Decision Outcome

Chosen option: "a desk command and an SDK helper", because the desk's list is already kept, already
per app and already in the order people opened things, and handing an app only the files it opened
itself shares nothing new.

* `desk.files.recent-here` (runtime, owner `desk.files`, not an agent tool) answers
  `{ files: [{ path, name, folder }] }`: the calling app's files from the recent list, newest first,
  at most eight. An agent or the desk itself gets none (agents read `desk.files.recent`). An app
  declares `cmd:invoke` for it.
* `@endue-ai/app-sdk` gains `startHere` and `offerStart`: under the empty state's title and button,
  a titled list of those files (name over folder, each a quiet button that opens the file with
  `desk.files.open`), then hint lines. `offerStart` asks again each time the empty section shows and
  speaks again when the desk's language changes. The rows and hints are `desk-start*` patterns in
  `@endue-ai/ui`.
* The eight apps call it with their own words: "Recent spreadsheets" and the like, that a file can be
  dropped on the desk, and one thing to say to Eris. Reader declares `desk.files.open` for its rows.
* A file that no longer opens is said on the app's status line, as its button's failure is.

### Consequences

* Good, because yesterday's file is one press away in every file app, in the desk's language.
* Good, because the hints teach the desk's other ways in (dropping, asking Eris) where people look.
* Neutral, because a new desk with no history shows only the hints until the first file is opened.
* Bad, because files opened outside the desk (Finder, another editor) are not offered; finding them
  in the person's folders is a later change that has to ask for those folders first.
