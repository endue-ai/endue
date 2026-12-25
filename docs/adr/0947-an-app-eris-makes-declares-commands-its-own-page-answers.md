---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An app Eris makes declares commands its own page answers

Amends [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes apps
and sketches). Follows [ADR 0017](0017-policies-are-data-apps.md) (the command registry) and
[ADR 0936](0936-an-undo-names-the-apps-own-command.md) (what an app names is its own).

Amended by [ADR 0949](0949-an-app-eris-makes-reaches-what-the-person-allows-in-one-review.md): a
made app may declare the calendar, picked files and named hosts, confirmed in one review; one that
reaches hosts, changes the calendar or changes files marks each command `readOnly` or
`irreversible` with risk `send`, and the core takes the marks from its saved manifest.

## Context and Problem Statement

An app Eris makes is a page in its own window with its own store (ADR 0807). It offers nothing to the
rest of the desk: the person cannot run anything of it from the talk line's list, and neither Eris
nor another agent can ask it to do anything. Every other app reaches the desk through the commands
it declares. A made app should too, without carrying more rights than it has, and without a way for
Eris to give it more than a page of its own.

## Decision Drivers

* A made app's command takes the path every app's command takes: the palette, Eris's tools, the
  rules for agents
* It runs in the app's page with the app's grants alone, whoever invokes it
* A brain declares and answers commands in the same call that writes the page
* An update keeps what the app had unless it says otherwise; the core, not the runtime, holds the
  line on what a saved app may declare

## Considered Options

* Commands in `make` and `edit`, each `<id>.<name>` and answered by the page with `desk.on`;
  `app.save` refuses every other contribution
* Commands that alias the desk's own (`runs`), so a made app can offer a shortcut to them
* Commands in `sketch` too

## Decision Outcome

Chosen option: "Commands in `make` and `edit`, answered by the page", because it adds no path a
command of an app the desk did not ship does not already take (ADR 0017, ADR 0936), and the core
refuses anything else.

* **What she declares.** `desk.eris.app.make` and `desk.eris.app.edit` take `commands`: at most
  twelve, each a `name` (lowercase English words joined by hyphens, at most 40 characters), a
  `title` (at most 60), an optional `description` (at most 400; the title when left out) and an
  optional `args` JSON Schema object (at most 4000 characters as JSON). Each becomes the app's
  command `<id>.<name>`, offered to agents with its description, and nothing else: no `runs`, no
  undo, no read-only mark, no key, setting, profile, file opener, display rule, palette provider,
  theme or computer verb, and no role.
* **Across versions.** `make` on an app she made before keeps its commands when the call names
  none; `commands: []` takes them away. `edit` takes the whole list, with its edits or alone, and
  `restore` and Undo bring back the commands of the version they bring back. `sketch` takes none:
  a sketch stays out of the launcher and expires after a week, so it has nothing to offer the
  palette. It keeps the commands of a sketch it changes, and one the person keeps becomes an app
  that `make` and `edit` can give commands.
* **How the page answers.** `desk.on(name, async (args) => result)` registers the handler through
  the SDK under the app's own id once the page is connected, so a call made earlier is kept until
  then. What the handler returns is the result; what it throws is the failure. The tool tells her to
  call it at the top of her script, before any await, so a command that opens the app finds its
  handler. A command then waits for the page's reads of its store in flight, and a turn more, so
  the page has put what it read in place before the handler adds to it, as `untilRead` makes an
  app's commands wait (#2012); while the last read failed, the command fails and the handler never
  runs, so nothing is saved over what the app keeps.
* **What the core takes.** `app.save` refuses a manifest that fills a role (`provides`), contributes
  anything but commands, declares a command outside `<id>.`, or gives one `runs`, `undo` or
  `readOnly`, and saves nothing. The runtime reads her `commands` first, saying what to change in a
  bad one, and builds nothing but those commands; the core is the line all the same.
* **Rights.** A made app's command runs in its page with the app's own grants, whoever invokes it,
  and every save takes those back (ADR 0807). Its commands are neither read-only nor irreversible:
  Eris runs them as she runs any app's command that is not irreversible, without a card (ADR 0268),
  and the page reaches nothing but its own store until the person grants it more. A read-only mark,
  and what Eris waits for once a made app can hold permissions, come with those permissions.

### Consequences

* Good, because the person and Eris reach a made app the way they reach every other app, and its
  commands show in the list, run and answer with nothing new in the command path.
* Good, because the core refuses a saved app that asks for more than its own commands, whatever
  the runtime sends.
* Bad, because Eris runs a made app's command without asking at any level, as she does any app's
  command that is not irreversible. That is safe while a made app holds no grant; the permissions
  that would change it have to settle what waits for the person.
* Bad, because a handler set after an await can miss the call that opened the page; the tool's
  words are the only guard.
* Bad, because a command waits for every read of the store in flight, even one it does not need.

### Confirmation

`crates/desk-core/tests/app_save_commands.rs` (what `app.save` takes and refuses);
`packages/runtime/src/eris-make/made-commands.test.ts`, `model.test.ts`, `commands.test.ts`,
`page-commands.test.ts` and `specs.test.ts`; and the runtime e2e
`packages/runtime/e2e/eris-make-commands.spec.ts`: the person runs a made app's command from the
list and its page answers, and Eris's call reaches the same handler with its result and its failure.

## Pros and Cons of the Options

### Commands in `make` and `edit`, answered by the page

* Good, because it is the command path every app already takes.
* Bad, because a page must be open to answer, so a command opens its window.

### Commands that alias the desk's own

* Good, because a made app could offer a shortcut to something the desk does.
* Bad, because an alias runs another command, outside the app's page and with the rights of the
  command it names, which is more than the app has.

### Commands in `sketch` too

* Good, because one call could show and offer at once.
* Bad, because a sketch is temporary and stays out of the launcher, so its commands would vanish
  from the list within a week.
