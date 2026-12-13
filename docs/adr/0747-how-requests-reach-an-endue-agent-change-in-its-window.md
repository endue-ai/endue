---
status: accepted
date: 2026-12-13
decision-makers: Team endue
---

# How requests reach an endue agent change in its window

Continues [ADR 0745](0745-an-endue-agents-connectors-and-devices-change-in-its-window.md) (what the
agent reaches) and [ADR 0746](0746-an-endue-agents-documents-change-in-its-window.md) (its
documents).

## Context and Problem Statement

The left column of an agent's Studio board shows the ways requests come in: its channels (Slack,
Discord, KakaoTalk …), endue Live, its API and MCP. endue.ai changes each in its own panel; the
desk's window only showed them and sent every action to the Agents app. A key's secret is shown
once and never again, and turning Live on makes the agent public. How does the window change them,
and what stays on endue.ai?

## Decision Drivers

* The same Channel, Live, API and MCP panels as endue.ai, in the agent's window
* A key's secret reaches only the shell, is shown once, and is never kept
* Nothing becomes public without the person saying so where they see it

## Considered Options

* Switches, a key of the agent's own and Disconnect in the inspector; setup that needs a provider's
  own pages (pairing a channel, Live's access, MCP's client dialog) on endue.ai
* Every setting of the four panels in the desk, pairing wizards included
* Leave them on endue.ai

## Decision Outcome

Chosen option: "switches, a key of the agent's own and Disconnect in the inspector", because these
are the changes a person makes again and again, while pairing a channel goes through Slack's,
Discord's or Kakao's own consoles and Live's access and payer rules are long forms endue.ai already
holds.

* **Contract.** `specs/platform/v0`: `PATCH` and `DELETE /api/v1/agents/{agent_id}/channel-pairings/{pairing_id}`
  (status `active` or `inactive`); the agent's settings carry `live` (`enabled`, `listed`) and `mcp`
  (`enabled`, `assets`), and change them; a key made with `agent_id` holds only `agents:read` and
  `agents:invoke` and expires in none, 30, 90 or 365 days.
* **Bridge.** `studio-reach.schema.json`: `studio.channels.update` and `.remove`, `studio.keys.create`
  and `.revoke`; `studio.agents.update` takes `liveEnabled`, `liveListed`, `mcpEnabled` and
  `mcpAssets`; the facets carry `settings.live`, `settings.mcp` and `apiEndpoint`. Only the shell
  makes a key: its secret crosses the bridge once, in that answer, and no other call returns it.
* **Core.** A key is created for the agent alone, with its own scopes; the endpoint is the
  platform's `/api/public/v1/agents/{id}/invoke`. MCP's `assets` reads as off while runs are off.
* **Inspector.** The board's Channel, Live, API and MCP rows open their parts in the window
  (`inspect/reach-control.ts`, `reach-view.ts`, `api-view.ts`). Channel: each pairing with its
  provider and state, a switch while it is connected or off, and Disconnect after asking; a new one
  is connected on endue.ai. Live: off at once, on only after asking; its endue.live address to copy
  or open; the rest of Live on endue.ai. API: the endpoint and a curl example, "Issue key" with a
  name and an expiry, the secret shown once with the example filled in until it is closed or the
  part changes, and Revoke after asking. MCP: runs and the connectors and outputs a run may use,
  the second only while the first is on, and the address and agent id a client connects with.
* **Pages.** The shell opens endue.live's pages as well as endue.ai's, so an agent's Live address
  opens in the system browser; nothing else is opened.

### Consequences

* Good, because a person turns a channel, Live or MCP off, or issues and revokes a key, without
  leaving the agent's window.
* Good, because a secret is never kept: it lives in the inspector's state until it is closed.
* Bad, because pairing a channel, a pairing's invoke policy, Live's access, language, category,
  payer and ads, account-wide keys and MCP's client dialog stay on endue.ai.
* Bad, because a channel that is off can also be one whose sign-in failed: endue AI marks both
  `inactive`, so the window says either may be the case.

### Confirmation

`crates/desk-platform/tests/reach.rs`, `crates/desk-core/tests/studio/reach.rs`,
`packages/runtime/src/bridge/studio.test.ts`, `packages/runtime/src/surface/endue/inspect-reach.test.ts`,
`desktop/desk/src/shell-studio.test.ts`, and `packages/runtime/e2e/endue-reach.spec.ts`.
