---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person's macOS Shortcuts are commands, each in the tier the person picks

## Context and Problem Statement

People already run their home through macOS Shortcuts: a shortcut turns the lights off, sets a
HomeKit scene or starts the coffee machine. Eris can control the computer but not the room. How do
the person's shortcuts become commands that Eris, agents, the talk line and the voice reach, without
a HomeKit client of our own, and without letting an agent run any shortcut it finds? (#1287)

## Decision Drivers

* Only the shortcuts the person picks become commands, each in the tier the person picks
* The person's own words ("불 꺼", "영화 모드") run a shortcut at once, with no brain and no network
* No window opens when a shortcut runs
* No new bridge method, and the hold for an agent's call is the one every command has (ADR 0464)
* Windows and Linux answer honestly, and a local MCP server (ADR 0423, ADR 0560) stays the way there

## Considered Options

* The core registers one command per chosen shortcut and runs it through `/usr/bin/shortcuts`
* The Shortcuts app registers its own commands through `cmd.register` and runs `shortcuts` itself
* A HomeKit client in desk-sys (HomeKit framework or Matter)

## Decision Outcome

Chosen option: the core registers and runs them, because a core-registered command can carry its
own `irreversible` and `risk` per shortcut, the core answers it on a thread with no app window
opening, and the gate, approval levels and Eris's tool search stay as they are. An app's command gets
its tier only from its manifest, and running one opens the closed app's window. A HomeKit client
needs an entitlement and a signed helper, and Shortcuts already reaches HomeKit scenes and Matter
devices the person set up.

* **desk-sys** (`shortcuts` feature): `Shortcuts { list, run(id, input) }`. `os()` runs
  `/usr/bin/shortcuts list --show-identifiers` and `shortcuts run <id> [--input-path -]
  --output-path -` with no shell, by identifier only (8-4-4-4-12 hex), killed after 60 s, output
  kept to 4 KiB of UTF-8 text. `os()` is `None` off macOS; `not_here()` names the local MCP server.
* **The choice.** The built-in app `endue.shortcuts` keeps `chosen` in its own setting: per shortcut
  its identifier, name, tier (`ask` or `now`) and up to 16 phrases. Only the app writes its setting,
  so no agent widens what it may run. A new choice starts at `ask`.
* **Commands.** The core registers `desk.shortcuts.list` (read only) and one
  `desk.shortcuts.run-<first 8 of the identifier>` per chosen shortcut under the provider
  `desk.shortcuts`, titled with its name and found by its name and phrases. `ask` is irreversible with
  risk `runs`, so an agent's call waits for the person at their approval level (ADR 0464); `now` runs
  at once. A change to the setting registers, updates and withdraws them live. Eris needs no scope
  for them: each carries its own tier.
* **Lines.** The short-line path (ADR 0472) gets a step before the grammar: a line that is one of the
  person's phrases, or a chosen shortcut's name with a run word ("영화 모드 실행해", "run Movie
  night"), runs that shortcut as the person, whatever its tier, because the person said it. A line two
  shortcuts claim goes on to the grammar and the brain. What the shortcut prints is what Eris says
  back, cut at 200 characters. Hands-free, such a line goes to Eris before the spoken grammar, so the
  person's words win over a built-in phrase.
* **Confinement** (ADR 0670). `/usr/bin/shortcuts` runs outside the sandbox of ADR 0505: a
  shortcut acts through Shortcuts and Home, which a sandbox around the `shortcuts` program does not
  reach, so confining it would refuse nothing a shortcut does. What bounds it is the person's choice:
  only a shortcut they picked becomes a command, and its tier (`ask` or `now`) decides whether an
  agent's call waits for them. An agent cannot add a shortcut, change its tier or run one by name.
* **Elsewhere.** Off macOS the list answers that there are no shortcuts and names Settings >
  Connections > Local MCP servers (Home Assistant has one); no run command is registered, and the
  app says the same.

### Consequences

* Good, because a scene the person built once in Home runs from the talk line, the voice and agents,
  in the tier they chose, with no HomeKit code in endue.
* Good, because the person's own phrase runs in about the time `shortcuts` takes, with no network.
* Bad, because a shortcut that asks a question or shows a dialog waits until its 60 s run ends; the
  person sees it in Shortcuts, not in the desk.
* Bad, because a renamed shortcut keeps its old name on its command until the app is opened again.
* Neutral: asking first by voice for an `ask` shortcut comes with spoken approvals (#1288); until
  then the card asks, as for every irreversible command.

## More Information

Issue #1287. Amends [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md):
the person's shortcut phrases are a step before its one catalogue. By-hand checks on a Mac:
`docs/qa/shortcuts-mac.md`.
