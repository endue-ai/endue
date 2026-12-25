---
status: accepted
date: 2026-11-21
decision-makers: Team endue
---

# Manifest data runs only its own app's commands, and a run made for another caller is checked as theirs

## Context and Problem Statement

An app's manifest is data the desk acts on: its keys, its aliases (`runs`), its palette provider's
results, its pack's `opens` and its profiles. The desk runs what that data names as `desk`, whose
`cmd:invoke *` is never held (ADR 0078), so a manifest that named another app's command had it run
on the desk's word. And a few built-in apps run commands on another caller's word under grants of
their own: Universal View and Views draw a view an agent or an app hands them, run its source and
its buttons with `cmd:invoke *`, and so lent that caller their grants. How does data stay data, and
how does an app run a command for someone else without lending its grants?

## Decision Drivers

* A manifest from any market says what its own app does, not what others' do
* What the built-in apps contribute keeps working as it does
* A view Eris opens keeps working: her tools run as they would for her, the rest asks or waits
* An app that runs commands for another caller never grants more than that caller holds

## Considered Options

* Refuse agents and apps every inline view, notice and action
* Restrict what each kind of manifest data may name, and let a run say whom it is for
* Run every contributed command as its app instead of the desk

## Decision Outcome

Chosen option: "restrict what each kind of manifest data may name, and let a run say whom it is
for", because the built-ins already name only their own commands and the desk's openers, and a run
made for its asker keeps a view an agent opened useful while it spends only that agent's rights.

* Keys: another app's key runs only its own command (`<id>.*`); a built-in's may run any or take
  one away.
* Aliases: one runs its app's own command, or the desk's opener of its own window, view or
  connector (`desk.apps.open`, `desk.views.open`, `desk.connectors.open`, `desk.universal.open`;
  `ALIAS_OPENERS` in `packages/runtime/src/policy.ts`). A universal view drawn inline in an alias is a
  built-in's alone. A caller of an alias cannot change what it opens.
* Palette providers: a result runs only its provider's app's commands, any for the desk's and the
  palette's own.
* Packs: `opens` runs only what the pack or an app it brings provides, or the desk's opener of one.
* Profiles: another app's carry its own id, so none replaces the desk's; no profile turns off the
  app that asks the person.
* `cmd.invoke` takes `onBehalfOf`: the core checks that caller too and holds an agent's irreversible
  call, and passes it on in `cmd.invoked`. The SDK's `ctx.commands.run(id, args, { onBehalfOf })`,
  the handler's `from.onBehalfOf` and `madeFor(from, self)` carry it; Universal View and Views run a
  view's source and actions made for whoever opened it, and refuse their link and access commands to
  other callers.
* An app page's post never says what only the shell says (`desk:key`, `desk:surface-leave`): the
  shell drops it, so a page cannot press the desk's keys.

### Consequences

* Good, because a manifest from any market reaches only its own app through the desk
* Good, because a view an agent opened runs under that agent's rules: its tools at once, the desk's
  commands after one question, an irreversible action after the person's approval
* Bad, because a third-party app can no longer bind a key to a desk command or another app's;
  the person binds those in keys.yaml
* Bad, because a command source naming a desk command in a view Eris opens asks the person once a
  session

## More Information

Extends ADR 0432. `packages/runtime/src/policy.ts`, `policies/aliases.ts`, `policies/profiles.ts`,
`propose/pack.ts`, `apps/palette/ui/providers.js`, `apps/universal/ui/`, `apps/views/ui/`,
`apps/desk/shell/src/web_host/relay.rs`, `crates/desk-core/src/core_cmd.rs`,
`specs/bridge/v0/cmd.schema.json`.
