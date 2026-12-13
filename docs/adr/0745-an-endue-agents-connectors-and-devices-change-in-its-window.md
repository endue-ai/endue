---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# An endue agent's connectors and devices change in its window

Continues [ADR 0744](0744-an-endue-agents-traits-tools-and-skills-change-in-its-window.md) (its
traits, tools and skills change in its window).

## Context and Problem Statement

endue.ai's Studio binds the person's connections to an agent, turns them on or off and takes them
off; it makes one of the agent's endue OS devices the default of its kind and detaches one. The
window's Studio board listed the agent's connectors and devices and opened the Agents app to change
them. Connecting a new service needs OAuth or a key, and attaching a device needs endue OS's list of
the person's devices, which the desk does not read. What does the window change, and what does it
leave to endue.ai?

## Decision Drivers

* The same changes as endue.ai for what is already the person's: their connections, the devices
  attached to the agent
* No half-built OAuth or endue OS flow
* The board follows a change at once

## Considered Options

* Bind, switch and remove connections; make a device the default or detach it; connect a new service
  and attach a device on endue.ai
* All of it, OAuth and endue OS included
* Keep opening the Agents app

## Decision Outcome

Chosen option: "what is already the person's, here; the rest on endue.ai", because those are the
changes that need only endue AI's agent-service, and a button takes the person to endue.ai for the
rest.

* **Contract.** `specs/platform/v0`: `bindAgentConnector`, `updateAgentConnector`,
  `unbindAgentConnector`, `listConnections` (200 at most), `attachAgentOsDevice` (`is_default`) and
  `detachAgentOsDevice`; a device row carries `is_default`.
* **Bridge.** `studio-resources.schema.json`: `studio.connectors.update`, `.remove`, `.add`,
  `studio.connections.list`, `studio.devices.default` and `.remove`; `StudioDevice.isDefault`. Like
  `studio.agents.update`, they answer any caller holding `studio:manage`.
* **Inspector.** `inspect/resources-control.ts` and `resources-view.ts`: Connectors lists the agent's
  connectors with their service, health, a switch and Remove after asking, "+ Add" offers the
  person's connections not yet on it, and "Connect a new service" opens endue.ai; Devices lists the
  attached devices with Default or "Make default" and Remove after asking, the agent's workspaces as
  they are, and "Attach device" opens endue.ai. After each change the facets are read again.

### Consequences

* Good, because the person chooses what an agent reaches without leaving its window.
* Bad, because connecting a service, reconnecting an expired one, a connector's settings and
  attaching a device stay on endue.ai.

### Confirmation

`crates/desk-platform/tests/resources.rs`, `crates/desk-core/tests/studio/resources.rs`,
`crates/desk-core/tests/studio/rows.rs`,
`packages/runtime/src/surface/endue/inspect-resources.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-resources.spec.ts`.
