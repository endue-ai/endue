---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# An agent's press opens no window, and its answer reads whole

Amends [ADR 0460](0460-the-talk-line-goes-to-an-agent-and-agents-float.md) (a press on an agent in
the agent bar "still opens the agent's window too") and the bubble of
[ADR 0770](0770-her-threads-find-their-target-and-she-hears-while-she-works.md), with the talk
line's sends of
[ADR 0775](0775-a-thread-stays-in-sight-the-talk-line-sends-to-agents-and-windows-glow-in-whose-colour.md).

## Context and Problem Statement

On the Mac (main of 12-17) three things went wrong around an agent's floating profile:

* A long answer ran out of its bubble as one line across the desk, under and over the windows. The
  kit's button keeps its label on one line (`white-space: nowrap`) and the bubble is that button;
  its box also lay outside the profile's, the only box the compositor draws over the windows.
* A line to an endue agent read "failed · 0.8 s" with no reason while the agent went on working. A
  new run in a conversation stops the one still going there (endue AI's supersede); that run's
  stop came back on the same conversation, and the line took it for its own end. A line endue AI
  refused before any run started (its credits ran out, the agent was busy or off) said nothing at
  all: the desk dropped the refusal and the line waited for good.
* A press on an agent in the bar opened its window at once. The person wants the window to come up
  from the conversation, the answer beside the face, not from the press that calls the agent.

## Decision Drivers

* An answer is read where it shows, never cut by a window
* A failure says why, or says that no reason came
* The bar calls an agent to talk to; its window is one press away, not forced

## Considered Options

* Fix the bubble, follow a line's own run, and let the bar open no window
* Fix the bubble and the failure only, keeping the bar's window

## Decision Outcome

Chosen option: "Fix the bubble, follow a line's own run, and let the bar open no window", because
it is what the person asked for and each part is small.

* The bubble wraps inside 280 px and stops at three lines; the whole line is its title. It stands
  left of the face where the desk ends on the right. The bubble and the line of handed work under
  a profile are boxes of their own in the `desk.floats` part, so the compositor draws them over the
  windows and they hear their own presses.
* A line follows its own run: the first run that starts in its conversation after it is sent. An
  end from another run is not its end. An end that names no run (refused before any started) is.
  Its own run stopped reads "It stopped before it finished"; a failure with no reason reads "No
  reason came back. Press to see the conversation."
* The core sends a line endue AI refused, or could not reach, before any run started as a
  `failed` step with endue AI's own words. A run that went silent after it started is left to the
  window's reattach, as before.
* A press on a local or endue agent in the bar or its list floats its profile, sends the talk line
  to it and opens the line with the caret in it, as a press on the profile does; no window opens.
  The bubble of what it answered opens the window on that conversation; the open button and a
  double press open it too. An agent the line cannot hand a line (ADR 0729) still opens its window.

### Consequences

* Good, because a long answer, a stop and a refusal each read as what they are.
* Good, because the bar and the profile do the same thing on a press.
* Bad, because reaching an agent's window from the bar takes a second press (open button, double
  press or its bubble).
* Bad, because a window that attaches to the run a line took over, after the line was sent, would
  be taken for the line's own run; only an open window does that.

### Confirmation

`packages/runtime/src/shell/talk-send.test.ts`, `agent-floats.test.ts`, `agent-said.test.ts`;
`desktop/desk/src/compositor-system.test.ts`; `crates/desk-core/tests/studio/thread.rs`;
`packages/runtime/e2e/agent-said.spec.ts` (the bubble's size and side in Chromium).

## More Information

The failing line was checked against endue AI's run service: a new start aborts the run still
going (`CLIENT_ABORT`), which the desk reads as `cancelled`.
