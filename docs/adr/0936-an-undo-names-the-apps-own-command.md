---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# An undo names the app's own command

Amends [ADR 0077](0077-undo-is-a-property-of-the-command-registry.md) (undo is a property of the
command registry) and the pack rule of [ADR 0108](0108-packs-bring-a-service-as-one-app.md) (packs).
Follows [ADR 0432](0432-an-agent-runs-unasked-only-what-an-app-offers-agents.md) (an app offers its
own commands and the desk's openers of its own window, view or connector).

## Context and Problem Statement

An app may only name its own commands wherever the desk runs one for it. That covers its command ids
(`cmd_ids::own_ids`), its key bindings and `runs` aliases (`policy.ts` `collect`), the button on its
notice (`core_ui`), its search results (`core_search`) and its palette results (the palette's
`ownResults`). A command's `undo` was the exception. A registration took any command id there, from
the call or from the manifest, although `specs/app/v0` describes the undo as a command "which this
app provides too". `cmd.undo` runs the inverse for whoever undoes, usually the person.

A look at every other place where the desk runs a command an app names found four more such
places:

* A pack's Apply runs the pack's `opens`, holding each to the pack, the apps it brings and the
  desk's openers of them. The apps a pack brings may include apps the desk already has; the rule
  did not tell them apart.
* Opening a data-only app (`desk.apps.open`, from the launcher, the palette or Eris) runs its
  `<id>.open` target as the desk. It read that target from the manifest, so the alias rule that
  keeps the palette's copy to the app's own never applied to it.
* An alias to a desk opener (`desk.views.open`, `desk.universal.open`) may hand it a `notice`, and
  `desk.views.open` a view drawn inline. A notice's action and an inline view's actions run when
  the person presses them, as the app that draws the view. The alias rule checked only what opens,
  and an alias passed a caller's `notice` on.
* A profile's `settings` go into the profile layer when the person switches to it. The person-only
  list, which an agent's `desk.settings.set` keeps to, did not apply to a profile. Gesture bindings
  (`desk.hands.bindings`) were not on that list, though key bindings were.

## Decision Drivers

* One rule for every place an app names a command: its own, or the desk's opener of its own
* What an app hands the desk to run later (a notice's action, a profile's settings) follows it too
* The desk's own commands keep any undo they name
* Nothing the built-in apps do changes

## Considered Options

* Refuse an undo outside the provider's own ids when the command registers
* Check the inverse when `cmd.undo` runs it
* Run the inverse as the provider instead of as whoever undoes

## Decision Outcome

Chosen option: "Refuse an undo outside the provider's own ids when the command registers", because
the registry then never holds such an undo, the provider learns why at once, and nothing at undo
time changes. The four places beside it take the same rule where they read what an app names.

* **Undo.** `cmd_ids::own_undo`, called by `described` for every `cmd.register`: an app names only
  `<its id>.*` as an undo and an MCP server only `mcp.<name>.*`, whether the call names it or the
  manifest declares it. A registration with another undo is refused (`invalid_params`), with the
  command, the undo and the ids it may name. The desk (`desk`) and the CLI name any, as before. The
  commands the core describes itself (ADR 0481) do not register through it.
* **Packs.** A pack the desk did not ship (`builtIn` false) opens its own commands and the desk's
  openers (`ALIAS_OPENERS`) of the apps it names. It opens no command of another app, built in or
  not. A pack the desk ships keeps today's rule.
* **Opening a data-only app.** `openerOf` takes the `<id>.open` target only when `aliasAllowed`
  passes it, so the person's open and Eris's run what the palette would. Otherwise the app has no
  window to open.
* **Aliases.** `aliasAllowed` keeps an inline `view` (for both openers) and a `notice` to built-in
  apps, and `aliasArgs` drops a caller's `notice` as it drops what opens.
* **Profiles.** A profile of an app the desk did not ship leaves out every setting only the person
  sets (`PERSON_SETTINGS`, the list an agent's `desk.settings.set` refuses, now in its own module),
  and `collect` says which in its ignored lines. A built-in's profile keeps its settings whole.
  `desk.hands.bindings` joins the list, beside `desk.keys.bindings`.
* Every built-in app's manifest names its own commands as undo, and a test keeps it so.

### Consequences

* Good, because an undo now follows the rule every other place already keeps.
* Good, because no built-in app changes: each already names its own undo.
* Neutral, because an app that named another's command as its undo now fails to register that
  command and says why; no app in this repository did.
* Neutral, because a pack the desk did not ship can still open the window, view or connector of
  an app it names, through the desk's openers.
* Neutral, because Eris can no longer set gesture bindings through `desk.settings.set`; the person
  sets them in Settings › Hand gestures, as key bindings in Settings.
* Neutral, because which identity a view an app provides runs with is decided in
  [ADR 0948](0948-a-view-an-app-supplies-runs-with-that-apps-grants.md).

### Confirmation

* `crates/desk-core/tests/undo_own.rs`: an app's undo of another app's or the desk's command is
  refused from the call and from the manifest, its own registers; an MCP server keeps to its own and
  the desk names any; every built-in app's manifest names its own undo.
* `packages/runtime/src/propose/pack.test.ts`: a pack the desk did not ship runs the desk's opener
  of a built-in app it names and its own command, and no other command of that app.
* `packages/runtime/src/apps-open.test.ts`: opening an app the desk did not ship runs no opener
  that names another command or hands a notice, and runs its own view's opener.
* `packages/runtime/src/policy.test.ts`: an alias handing its opener a notice or an inline view is
  dropped for an app the desk did not ship and kept for a built-in; such an app's profile keeps no
  person-only setting, a built-in's keeps all.
* `packages/runtime/src/policies/aliases.test.ts`: a caller's notice is dropped.
* `packages/runtime/src/policies/settings-commands.test.ts`: an agent cannot bind a gesture or a
  key.

## Pros and Cons of the Options

### Check the inverse when `cmd.undo` runs it

* Good, because entries already on the stack are checked too
* Bad, because the provider learns of the mistake only when someone undoes, and the stack would
  hold entries that never run

### Run the inverse as the provider instead of as whoever undoes

* Good, because the inverse would carry only the provider's grants
* Bad, because it changes how every inverse runs and is approved (ADR 0077, ADR 0470), for the
  desk's own commands too
