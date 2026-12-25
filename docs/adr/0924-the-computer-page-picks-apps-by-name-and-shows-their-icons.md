---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# The Computer page picks apps by name and shows their icons

Amends [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) (the Computer page's
app list) and goes with [ADR 0900](0900-eris-is-kept-to-one-window-and-checked-for-real.md) (the page's
check and what she did lately).

## Context and Problem Statement

The Computer page narrows Eris to the apps the person lists, but the list took a bundle id typed by hand
(`com.apple.Safari`), which a person does not know, and every row looked the same: a name in text, or the
id where the page knew no name. What she did lately repeated one line per act, so a run of the same key
press filled the list. How does a person choose apps they recognise, and see at a glance which app each row
is, without the page reading more of the computer than it does now?

## Decision Drivers

* A person picks an app by the name they know, in their language, never by a bundle id
* Every app on the page carries the icon Finder and the Dock show for it
* Nothing is read that the page's `computer:see` grant does not already reach; no new permission
* The page stays a static page with no OS access of its own (ADR 0123)

## Considered Options

* A bridge method that answers apps' icons and names: `computer.apps.icons`
* Icons in `computer.apps.list` and `computer.apps.installed` answers
* A file URL to each app's bundle for the page to load

## Decision Outcome

Chosen option: "a bridge method that answers apps' icons and names", because only a page that shows apps
asks for icons, and it asks once per app while it lives; folding PNGs into every listing would make each of
Eris's `apps` calls heavier for pictures she never looks at, and a page cannot read files.

* `computer.apps.icons { apps, size?, scope }` takes 1 to 64 bundle ids or names and answers, for each app
  found, its bundle id, the name the person sees and a square PNG at twice the points asked for (16 to 128,
  32 by default). A name is matched among the running apps, then the installed ones, and only a name the
  app goes by counts. An app neither running nor installed, or one the scope does not reach, is left out.
  `Computer::icon(bundle_id, pixels)` draws it (NSWorkspace on macOS); elsewhere it is unsupported and the
  page keeps its own mark.
* The page's field finds apps by any name they go by (`computer.apps.installed`), and with no words offers
  the apps running now; each offered app is added with one press, or the first with Return. The chosen
  apps, what agents did lately and the per-app figures show each app's icon and name.
* What she did lately lists a run of the same act by the same agent in the same app as one row with how
  many times it ran; a failure, another app or another agent starts a new row.

### Consequences

* Good, because a person picks Safari as "Safari" or "사파리" and sees its icon, and a bundle id is only the
  small line under the name.
* Good, because the method reads nothing new: the apps it reaches are those the scope already reaches.
* Bad, because each new app on the page costs a call that draws its icon; the page asks for many at once
  and remembers them, and an app without an icon is not asked for again.
* Neutral, because an app chosen before but no longer installed keeps its id and the page's own mark.

### Confirmation

`specs/bridge/v0/vectors/*/computer-apps-icons-*.json`; `crates/desk-core/tests/computer/reading.rs`
(by id or name, at twice the points, the scope, a computer without icons); `crates/desk-computer/tests/macos.rs`
(Finder's icon, by hand on a Mac); `apps/computer/tests/apps-view.test.ts`, `page.test.ts` and
`recent.test.ts` (the picker, icons on every row, a run of one act as one row).
