---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# In the walk she rings the desk's row in the system's settings

Builds on [ADR 0813](0813-after-the-first-run-she-walks-through-the-permissions-by-herself.md)
(her walk through the permissions after the first run), which left pointing at the switch for a
later step, and on [ADR 0635](0635-eris-draws-her-marks-in-a-see-through-window-per-display.md) (her rings over other
apps).

## Context and Problem Statement

The walk opens each page of the system's settings, but the page lists every app that asked, and
the person has to find the desk among them. The desk is listed by its bundle's name, "endue", while
her words said "endue Desk". The rows move between macOS versions and with the number of apps
listed, so a fixed place to point at is wrong more often than right. Reading the page's interface
finds the row wherever it is, but the runtime holds no `computer:see`, and a prompt for it in the
middle of the walk is one more question.

## Decision Drivers

* The person finds the switch at a glance, in any macOS version
* She never clicks it: the system ignores input that is not the person's
* The runtime reads no other app's interface for this

## Considered Options

* The runtime holds `computer:see` for the system's settings only, finds the row by its name and
  rings it
* Ring a place on the page kept per macOS version
* Ask the person for `computer:see` during the walk
* No ring, words only

## Decision Outcome

Chosen option: "`computer:see` for the system's settings only", because the row is found wherever
the page puts it, and the grant reaches no other app.

* At boot the runtime (`desk`) is granted `computer:see` with `apps: ["com.apple.systempreferences"]`
  (`crates/desk-boot/src/grants.rs`). The core checks a read's root app against it, so the frontmost
  app being any other refuses without a prompt.
* While a step waits, she looks for the desk's row on the page in front (`computer.ax.find`,
  title "endue", exact), prefers its switch over its label, and rings it with "Turn this on"
  (`computer.point`, 15 s), drawn again every 14 s until the permission is on
  (`packages/runtime/src/eris/setup-guide.ts`).
* She rings only once accessibility is on (reading needs it) and only on a page: a permission never
  asked opens the system's own prompt, which she does not read.
* Her words name the desk as the system lists it: "endue".

### Consequences

* Good, because the switch is marked on every page after accessibility, in any version
* Good, because the grant is narrow and checked by the core, as an app's would be
* Bad, because the first step, accessibility itself, has no ring
* Bad, because a page that names the desk otherwise (a localized or renamed bundle) shows no ring,
  only her words

## More Information

The ring is her mark of ADR 0635, drawn in the see-through window over the display; the desk's
row is still the person's to turn on.
