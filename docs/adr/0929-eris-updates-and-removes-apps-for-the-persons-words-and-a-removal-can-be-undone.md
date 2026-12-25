---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# Eris updates and removes apps for the person's words, and a removal can be undone

Builds on [ADR 0867](0867-eris-offers-a-missing-official-app-only-for-the-persons-own-words.md)
(the person's own words in a turn), [ADR 0901](0901-an-official-app-the-person-asked-for-installs-at-once-with-undo.md)
(an official app asked for installs at once, with Undo) and
[ADR 0912](0912-a-market-app-keeps-the-version-an-update-replaced-to-go-back-to.md) (Go back).

## Context and Problem Statement

A person tells Eris "update all my apps" or "Docker 지워 줘". Eris could install an app the person
asked for, but she had no way to update or remove one. The person had to open Settings and do it.

Removing is the riskier act. `app.remove` takes the app with its grants, store, secrets, database
passwords and connectors' instances at once, and nothing brings them back. A misheard line, or an
agent acting on a page it read, would cost the person their data.

## Decision Drivers

* Eris updates and removes only what the person's own words asked, never on her own or for a page
* A removal can be undone for a while, data and all, then it is gone for good
* The desk's own apps (the installer's) are not removed this way
* One way to hear the person's words, shared with the official install (ADR 0867, ADR 0901)

## Considered Options

* Hear the words in the core per turn and gate the call; keep a removed app seven days
* Ask the person with a card for every update and removal Eris makes
* Let Eris remove at once, and offer the removed app back from the market later

## Decision Outcome

Chosen option: "Hear the words in the core and keep a removed app seven days", because it follows
the official install's design (the person's words decide, the notice undoes) and keeps the data.

* **The words.** The first time a turn offers its tools, the core reads the person's own words for
  one act, update or remove, in the desk's six languages. English, German and French words match
  whole; Korean, Japanese and Chinese stems match inside a word. A negation anywhere ("don't", "지
  마", "しないで", "不要", "nicht", "ne … pas") asks nothing, and so does a line that asks both acts.
  A command id or tool name inside the line names nothing, so an agent cannot ask for itself.
* **The apps named.** The words name an installed market or official app by its manifest's name, the
  catalog's names in every language, or the last part of its id. An update names all when the words
  say all, or speak of apps without naming one. A removal always names its app.
* **The tools.** `desk.apps.update {app?}` and `desk.apps.remove {app}` (the runtime's) are offered
  only in a turn that asked their act, each with the desk's line of what was asked. A call the words
  did not ask, or for an app they did not name, is refused before it is invoked. A call they asked
  carries `appsAsked` on `cmd.invoked`; below the approval level `every` it waits for no card, and
  Eris needs no scope prompt for it. The runtime runs neither for an agent without `appsAsked`, nor
  for a routine.
* **An update** installs at once what asks for nothing new and comes verified, noted with Go back. An
  update that asks for more is left to the person's review, noted with Review (Settings › Market at
  the app). With no app named, every app that has an update goes; several are noted in one notice.
  An update of all leaves out an app the person pinned (ADR 0914); naming it updates it, as by
  hand. Otherwise the ask runs whatever the app's own Updates choice says.
* **A removal** asks first when the app's window holds unsaved work. Then `app.remove` with `keep`
  takes the app out at once: it unloads, leaves app.list, its grants are taken back and its
  connectors' items leave the index. Its folder and record move to `<market>/.market/removed/<id>/`
  beside `held.json` (when, until when, whether it was on, the lasting grants). What it kept about
  the person stays where it is: its store with its connectors' instances, its secrets, database
  passwords and SSH hosts, its kept bundles and go-back copy. The answer names how many grants went
  and how many saved items wait, and until when; the notice says so and offers Undo.
* **Undo** (`desk.apps.restore`, the person's alone) calls `app.restore`. It puts the app back as the
  start loads a market folder (an official app only as its release signed it), on or off as it was,
  with its lasting grants. Its connectors sync again from the start, since their items left the index.
* **For good.** When the seven days end (checked at every `market.list`, which runs at start and every
  four hours, and before every restore) or another install of its id comes first, the kept copy goes
  with everything it kept.
* Only an app a market or the desk's release list installed can be kept, not a pack. The installer's
  apps have no market record, so the core refuses them.

### Consequences

* Good, because "update all my apps" and "Docker 지워 줘" are done in the turn, and nothing an agent
  reads can make Eris update or remove an app.
* Good, because a removal Eris made is undone with one press for seven days, data included.
* Bad, because a removed app's data stays on disk for seven days after the person removed it. A plain
  removal (Settings) still takes everything at once.
* Bad, because a line that names an app's content ("Docker 컨테이너 지워 줘") also names the app.
  The words gate the act but do not understand it; Eris's own reading decides, and Undo covers a
  misreading.
* Neutral, because words outside the six languages' lists leave the act to the person in Settings.

### Confirmation

`crates/desk-core/tests/apps_asked.rs` pins the words in six languages, negations, identifiers, a turn
the person did not start, the tools offered only when asked and the card at `every`.
`crates/desk-core/tests/app_held.rs` pins the kept removal, Undo as it was, the seven days, another
install first, a restart and an official app. `crates/desk-core/src/apps_asked_words/tests.rs` pins
the words. `packages/runtime/src/policies/app-tools-manage.test.ts` pins the runtime's tools, their
notices and Undo.

## Pros and Cons of the Options

### Ask the person with a card for every update and removal

* Good, because the person sees each act before it runs
* Bad, because the person already said it in their own words; a card asks them twice, and the
  official install (ADR 0901) chose the notice with Undo over a card for the same reason

### Remove at once, offer it back from the market later

* Good, because the core keeps nothing extra on disk
* Bad, because the store, secrets and connectors' instances would be gone; getting the app back
  would not get the person's data back
