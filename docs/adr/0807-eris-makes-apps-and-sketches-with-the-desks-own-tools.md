---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# Eris makes apps and sketches with the desk's own tools

Builds on [ADR 0093](0093-desk-is-the-builders-garage.md) (the desk is the builder's garage) and
[ADR 0637](0637-eris-answers-with-a-card-beside-her-and-charts-draw-a-few-series.md) (her answer
card). Uses the local apps folder of [ADR 0107](0107-one-market-format-for-every-kind.md).

## Context and Problem Statement

A person who asks Eris for an app ("할 일 관리 앱 하나 만들어 줘") got nothing: no tool of hers made,
wrote or installed an app. `desk.propose` makes views, profiles and key bindings; the market installs
only what an index lists; handing the work to Claude Code or Codex in a work folder needs one of them
installed and signed in, and still left an app the desk read only at its next start. A local brain
searched the desk's tools for sixteen minutes and stopped. Her visuals were the card beside her: a
title, Markdown, a table of 8 × 20 and three chart kinds, gone in seconds, kept only as a view.

## Decision Drivers

* Making an app works on every brain, the smallest on this computer too, with nothing else installed
* What she makes is an app like any other: in the launcher at once, in a window, after a restart
* A visual can be anything a page can draw, kept for a while without filling the launcher
* What she makes can take nothing the person did not give: no network, no grant it did not ask for

## Considered Options

* Hand the work to a coding agent (`endue.local-agents.work`) and install its folder
* A desk tool over a new core method that writes and installs a UI app at once
* Richer cards only: more parts in `desk.eris.card`

## Decision Outcome

Chosen option: "a desk tool over a new core method", because it needs no other program and no
restart, and every brain only has to call it.

* **app.save** (bridge, `app:manage`). A UI app inside `local.` with its text files lands in the
  local apps folder (`<data>/apps/<id>`, beside market installs) through the same checked landing as
  a market bundle, and is installed at once: `app.changed` `installed`, or `updated` for a new
  version, whose windows reload. It never replaces a built-in, a market install or an app of another
  folder (`already_exists`). Every save takes back the app's grants, since its code is new; its store
  stays, so a changed app keeps its data. `temporary` lands it in `<data>/apps/.temporary/<id>`
  instead: `app.list` marks it `temporary`, the launcher leaves it out, each start installs it again
  while it is under a week old and deletes it after. A save of the same id without `temporary` keeps
  it for good; without `files` it keeps the temporary folder's files. `app.remove` also takes a
  `local.` app of that folder, with its folder.
* **`desk.eris.app.make`.** Name, then a template with its data, or the page she writes (`html`,
  `css`, `js`). Six templates work with no code: checklist, notes, counter, timer, table, chart, in the
  desk's language. Every page gets the desk's tokens and base sheet and a `desk` object over the app
  SDK, `desk.load` and `desk.save` on the app's own store. The app opens in a window, the notice says
  where it is, with Undo. `app` names one she made to change it; the ids she made are kept in the
  runtime's store (`eris.apps`), and only those and her sketches are hers to change or remove
  (`desk.eris.app.remove`). Undo of a new app removes it; of a change, it brings back the version
  this session replaced.
* **`desk.eris.sketch`.** A page as free as the app's, shown in a window as a temporary app; `sketch`
  changes it. `desk.eris.sketch.keep` keeps one for good under a name, when the person asks. The card
  stays for the short answer beside her.
* **Bounds.** App pages keep the scheme's CSP: no network, no frames; whatever they need beyond
  their store they ask with perm.request like any app. The tools fall under `desk.eris.*`
  (ADR 0296), and none is irreversible: each has a way back.

### Consequences

* Good, because "make me an app" ends in an app in seconds on any brain, and a small local model only
  has to pick a template and a name.
* Good, because diagrams, maps and pages with controls are hers to show, kept for a week, and kept for
  good in one word.
* Bad, because a page she writes runs code on the desk; the scheme's CSP and the bridge's permissions
  are what bound it, as for any local app, and her own judgement what it does inside them.
* Bad, because Undo of a change made before this session started cannot bring the earlier version
  back: the desk keeps no copy of it.

## More Information

Amended by ADR 0895: a made page has the kit's elements and its answer parts, which the checklist, counter
and chart templates are drawn with.

Amended by [ADR 0907](0907-eris-reaches-for-an-installed-app-then-an-official-one-then-the-market-then-making-one.md):
the make tool's description ends with the order (an installed app's command, an official app, the
market, then making one; the person's words first), and what a page may use describes the `html`
argument.

Amended by [ADR 0908](0908-eris-keeps-editing-an-app-she-made-in-versions.md): every save of an app
`app.save` wrote is a new version, raised past the one it replaces, which the core keeps (the last
ten); Eris reads her apps (`desk.eris.app.read`, over `app.source`) and changes part of the version she
read or brings an earlier one back as the newest (`desk.eris.app.edit`); Undo of a change brings the
version it names back, after a restart too.

Amended by [ADR 0909](0909-eris-checks-an-apps-page-after-she-makes-or-changes-it.md): every page she
makes runs a check first and tells the desk what went wrong in it; make, sketch and edit wait at most
five seconds for that report and put it in their result, with two tries to fix it before she tells
the person plainly.

Amended by [ADR 0952](0952-eris-hands-a-larger-app-to-a-coding-agent.md): for a larger app she hands
the job to Codex or Claude Code (`desk.eris.app.build`), asked every time, confined to a folder in
`builds/` beside the apps folder; what it writes is checked as her own page, and only the person's
Install saves it as hers. A page now holds up to 400,000 characters of HTML, 200,000 of CSS and
600,000 of script, for her own apps too.
