---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's traits, tools and skills change in its window

Continues [ADR 0742](0742-an-endue-agents-studio-changes-in-its-window.md) (an endue agent's
Studio changes in its window) and [ADR 0743](0743-an-endue-agents-memory-changes-in-its-window.md)
(its memory).

## Context and Problem Statement

endue.ai's Studio turns an agent's traits on and off, chooses which built-in tool groups it may
use, and binds, switches and removes its skills. The window's Studio board showed which traits are
on, which tool groups the agent has and its skills, and pressing them opened the Agents app. How
does the window change them, given that endue AI sets a trait whole, keeps the tool groups as one
list, and binds a skill from the person's installations?

## Decision Drivers

* The same switches as endue.ai, in the agent's window
* A trait's own settings survive turning it on or off
* Parts that need more than a switch (Dream's routine, each trait's settings, the skill catalog)
  are not half-built here

## Considered Options

* Switches for traits, tool groups and skills; Dream and each trait's settings on endue.ai
* All of endue.ai's trait settings in the window now
* Keep opening the Agents app

## Decision Outcome

Chosen option: "switches, the rest on endue.ai", because a switch is the change people make most,
and endue AI's trait and tool APIs replace what they get whole, so the core must send what it read.

* **Contract.** `specs/platform/v0`: `upsertAgentTrait` (the trait's params sent back as read),
  `AgentSettingsUpdateRequest.disabled_tool_groups` (the whole list), `updateAgentSkill`,
  `removeAgentSkill`, `registerAgentSkill` and `listInstalledSkills`.
* **Bridge.** `studio-abilities.schema.json`: `studio.agents.trait` (Personality, Self-evolving,
  Self Configuration, Autonomy; not Dream), `studio.skills.update`, `.remove`, `.installed`, `.add`;
  `studio.agents.update` takes `disabledToolGroups`. Like `studio.agents.update`, they answer any
  caller holding `studio:manage`.
* **Inspector.** `inspect/abilities-control.ts` and `abilities-view.ts`: Trait lists the five traits
  with endue.ai's descriptions and a switch each, Dream's switch shown but left to endue.ai, and a
  way to endue.ai for each trait's settings; Built-in tools lists the groups endue AI offers the
  agent with endue.ai's summaries; Skills lists the agent's skills with a switch and Remove after
  asking, and "+ Add" offers the person's installed skills not yet on the agent. After each change
  the facets are read again, so the board follows.

### Consequences

* Good, because the switches people use most change where the agent is shown.
* Bad, because Dream, each trait's settings, a single tool inside a group and the skill catalog stay
  on endue.ai for now.

### Confirmation

`crates/desk-platform/tests/abilities.rs`, `crates/desk-core/tests/studio/abilities.rs`,
`packages/runtime/src/surface/endue/inspect-abilities.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-abilities.spec.ts`.
