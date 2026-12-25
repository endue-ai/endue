---
status: accepted
date: 2026-10-29
decision-makers: Team endue
---

# The desk's default policies are data-only apps, layered like an Emacs init

## Context and Problem Statement

The runtime has mechanisms (surfaces, a grid, a shortcut router, theme tokens) but no policy: nothing
says where a new surface goes, which key runs what, which app opens a file, how long a notification
stays, or what a profile turns on. Emacs keeps the same split: the C core has windows and keymaps, and
`window.el`, `bindings.el`, `files.el`, `desktop.el` and `init.el` decide how they are used. Where do
Desk's defaults live, and how does a person or an app change them?

## Decision Drivers

* Built-in features use the same API as community apps, so built-ins can be replaced (design, rule 2)
* Everything is a command: keys, the palette, Eris and agents call the same ids (rule 3)
* Policies change while Desk runs and need no code review of their own (rule 4)
* One place for a person's own choices: `init.yaml` (ADR 0016)

## Considered Options

* Data-only `policy` apps, with every app able to contribute the same data, layered in a fixed order
* Policies as code in logic (Wasm) apps that answer hooks
* Policies hard-coded in the runtime, configured only through `init.yaml`

## Decision Outcome

Chosen option: "data-only policy apps", because data can be validated by the spec at install, layered
without running anything, and replaced by turning one app off and another on.

* `app.json` gains `contributes` (`specs/app/v0/contributes.schema.json`): `commands`, `keys`,
  `display`, `files`, `themes`, `settings` and `profiles`. Any app may contribute; a new kind,
  `policy`, has no entry and contributes only.
* Nine built-in apps carry the defaults: `desk.display`, `desk.keys`, `desk.palette` (a UI app, the
  only one with code), `desk.buffers`, `desk.files`, `desk.session`, `desk.notify`, `desk.theme` and
  `desk.profiles`.
* Layers, each over the one before: built-in `desk.*` apps, the other enabled apps in `app.list`
  order, `init.yaml` settings, the active profile's settings, then changes made while Desk runs. A key
  bound again wins; display and file rules of a later layer are asked first; settings and themes outside
  an app's own id are ignored. Replacing a default whole is turning its app off.
* The runtime keeps the mechanisms and the commands that drive them (`desk.buffers.next`,
  `desk.files.save`, ...). A built-in command is available while the policy app that owns it is on.
* There is one command registry, the core's (bridge `cmd.*`): the desk's commands are not a second
  system beside it.
  * The runtime registers each built-in command as the caller `desk` while its policy app is on, and
    unregisters it when the app goes off. It answers their `cmd.invoked` events itself.
  * The app host registers what a manifest declares in `contributes.commands`, as that app, when the
    app mounts; an app may register more with `cmd.register`. `contributes.commands` is the static
    form of `cmd.register`, and one `CommandId` definition serves both.
  * Everyone runs commands the same way, with `cmd.invoke` under a `cmd:invoke` grant: the person's keys
    (as `desk`, which the app grants every id), the palette (its manifest asks for every id), Eris,
    other apps and, later, agents and the CLI. The provider hears `cmd.invoked` and answers with
    `cmd.answer`, which reaches the caller as `cmd.answered`. These two were added to the `cmd.*`
    contract so a command's result, a pick, say, gets back to whoever asked.
  * The SDK's `ctx.commands.run`, `list` and `on` are thin wrappers over `cmd.invoke`, `cmd.list` and
    `cmd.invoked`/`cmd.answer`. The keymap and the palette read the registry, not a list of their own.
  * The desk's requests to one app (`desk.files.visit`, `desk.files.save`, `desk.buffers.show`, ...)
    are not commands: no one else may run them, so they stay messages from the runtime to that app.
* The core serves what the runtime cannot do alone: `init.get` (the caller's own settings and the start
  profile) and `ui.notify`, which reaches the runtime as a `ui.notified` event after the permission
  check. Settings changed while Desk runs last until it quits unless a profile saves them; Desk never
  writes `init.yaml`. The setting names apps contribute are full names (`desk.notify.dnd`, as
  `init.yaml` writes them); bridge `settings.*` keys values per owner and key. Once the core serves
  `settings.*`, those values become one more layer, between `init.yaml` and the profile.
* "Modes" become profiles, so the word does not collide with Emacs modes: `apps/profiles`,
  `desk.profiles`, and `init.yaml`'s `mode` key becomes `profile`.

### Consequences

* Good, because every default is a file a person can read, and an app can ship a keymap or a theme with
  no code at all.
* Good, because the spec validates every contribution at install, so a typo fails the app, not the desk.
* Bad, because policies cannot compute: a rule is a match and an action. Behaviour beyond that is a UI or
  logic app answering a command.
* Bad, because the layer order is fixed; an app cannot ask to go before the built-ins.

## More Information

`specs/app/v0/contributes.schema.json`, `specs/bridge/v0/{init,cmd}.schema.json`,
`crates/desk-core/src/core_cmd.rs`, `packages/runtime/src/{commands,app-commands,policy,settings}.ts`,
`packages/bridge/src/stub-commands.ts`, `packages/runtime/src/policies/`, and the
apps `display`, `keys`, `palette`, `buffers`, `files`, `session`, `notify`, `theme` and `profiles`
in `apps/`. Design:
`docs/ko/desk-structure.md`, "Emacs 처럼, 하나의 OS 처럼".
