---
status: accepted
date: 2026-12-15
decision-makers: Team endue
---

# Eris's brief cites only what her task read

## Context and Problem Statement

Asked to prepare a meeting, Eris reads the calendar, mail, a sheet and a document and writes it
up (#1500, W-12 of epic #1493). A written brief is worth as much as the person can trust each line
of it: where a line came from, and where two places disagree. A brain can write a plausible line
from nowhere, or name a source it never read. The desk sees every answer of her task, so it can
know what she read; the brain alone cannot be held to it.

## Decision Drivers

* Every line of a brief names a source the person can follow, in words they read.
* A line from nowhere, or a made-up source, is stopped before anything is written, whatever the
  brain.
* Nothing is decided for the person where the sources disagree.
* Apps answer as they do today: no app has to learn a new field.

## Considered Options

1. A rule in the brain's prompt: cite your sources.
2. Each provider adds its sources to its answers, and the brief trusts what the brain gives.
3. The core cites each read's answer as it comes back for the desk's turn, keeps the turn's refs,
   and the brief accepts only those.

## Decision Outcome

Chosen option: 3, because the core is the one place that sees every answer of the turn, whoever
answered it, and so can refuse a source no read gave. A prompt rule (1) is followed or not; a
brief that trusts the brain (2) cannot tell a real source from a made-up one.

* **The cite.** As cmd.answer brings back the answer to a known read (Apple Mail, Notes, Safari,
  Reminders, Contacts, the calendar and mail apps, the explorer's read, a document's text), each
  item gets `cite: { label, ref }`: a label a person reads ("Mail · Kim · 2026-12-14",
  "budget.xlsx") and a ref (`mail:101`, `endue.calendar:ev-1`, `file:~/Documents/budget.xlsx`).
  The key is `cite`, since an item's `source` already names its connector and instance; the
  desk's scripts' `source` ref (ADR 0765) becomes the cite's ref.
* **The turn's refs.** The desk's turn keeps every ref its answers gave, and the files the person
  attached to its line; they go when the turn ends. A ref may name a place after `#` (a page, a
  sheet's cell, a heading) in what was read.
* **Reconcile.** `desk.eris.reconcile` (read-only) groups records (`key`, `value`, `source`):
  values that agree are one with all their sources (numbers however written); values that differ
  are a conflict with each side's sources. A source no read gave is named.
* **The brief.** `desk.eris.brief` writes a new Markdown file in the person's Documents folder,
  never over one. A line with no source, or with a ref the turn does not hold, is refused with the
  reason, and nothing is written. Each line ends with its sources' numbers; the sources are listed
  at the end under the desk's own labels; a line marked `conflict` shows as one, in the person's
  language. It changes something, so her check comes before she says she is done (ADR 0671), and
  its answer gives her the lines and sources to check against.

### Consequences

* Good, because a brief's every line names a source the task read, and a made-up one never reaches
  the file.
* Good, because apps keep answering as they do; the core's table of reads cites them.
* Bad, because a read the table does not know is not cited, so its answers cannot be cited until
  the table names it.
* Bad, because a ref names what was read, not that the line says what it says: the brief proves
  where a line came from, not that the brain read it right.

## More Information

#1500. Tests: `crates/desk-core/tests/eris_brief.rs` (errand "prepare tomorrow's investor
meeting"), unit tests in `eris_sources.rs` and `eris_reconcile.rs`. Owed by hand on a Mac: the same
line with the real calendar, Mail, a sheet and a document.
