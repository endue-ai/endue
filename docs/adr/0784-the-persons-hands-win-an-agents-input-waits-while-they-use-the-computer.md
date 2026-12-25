---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# The person's hands win: an agent's input waits while they use the computer

Amends [ADR 0120](0120-computer-use-lives-in-desk-computer.md) (computer use lives in
desk-computer) and [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md)
(Eris uses the computer under grants and approvals).
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): on a Mac a
click, a move and a scroll go into their window and leave the pointer, so a hand on the mouse holds up none of them.

## Context and Problem Statement

When Eris or another agent operates the computer, its clicks and keys go out on the same pointer
and keyboard the person uses. If the person reaches for the mouse while she is acting, both move the
same pointer: her click lands where they were going, or their typing mixes into hers. The stop key
(ADR 0620) ends everything, which is too much for "let me do this one thing first". ADR 0120 left
out watching the person's input, because a global input tap needs Input Monitoring on macOS, one
more permission to ask for. How can the person's own input take the computer back for a moment,
without a new permission, and without the desk's own posted input counting as theirs?

## Decision Drivers

* The person never fights an agent for the pointer: their hand always wins
* No new OS permission; no input tap or hook that reads what they type
* The desk's own posted input never makes it wait
* A button or key the agent holds down never mixes with theirs
* Testable on a clock, without a real keyboard

## Considered Options

* Before each posted event, ask the OS how long ago the last input came, and compare it with when
  the desk last posted
* A global input tap that sees each event and drops the desk's own by its mark
* Leave it to the stop key

## Decision Outcome

Chosen option: "ask the OS how long ago the last input came", because every system answers it
without a permission and without seeing what was typed: macOS
`CGEventSourceSecondsSinceLastEventType` on the HID system state, Windows `GetLastInputInfo`, X11
MIT-SCREEN-SAVER's `ms_since_user_input`. Wayland does not tell an app, so there it never waits.

* `Computer::input_age()`: how long ago the last keyboard or pointer input reached the OS, the
  desk's own included where the OS counts it; `unsupported` where it cannot say.
* `Control::with_hands(Hands { still: 1 s, give_up: 30 s })`. Before each posted event (after the
  rate limit's wait, so input during it counts) the control asks `input_age`. The input is the
  person's when it is younger than `still` and came more than `MARGIN` (50 ms, the OS's lag in
  taking the desk's own event) after the desk's own last event. The event then waits, looking again
  every 50 ms, until they have let go for `still`. An act that holds a key or button down stops
  instead and lets go of it. A wait past `give_up` ends the act, `cancelled`; the stop flag ends a
  wait as it ends any act. Accessibility actions, launches and window acts move neither the pointer
  nor a key, so they never wait.
* `Control::act_watching(action, watch)` tells `watch` `HandsState::Waiting` when a wait starts and
  `Back` when it ends; an error from the watcher ends the act.
* The core's control (the seat) has hands. Its watcher publishes `computer.activity` `waiting`, and,
  on `Back`, checks again that the act still reaches the app it was allowed for (the person may have
  brought another app to the front) before it publishes `acting` again.
* `ComputerActivityState` gains `waiting`. The banner says she waits until the person lets go, and
  stays up for the whole wait instead of going after its idle time; the Computer page adds no row
  for it.

### Consequences

* Good, because the person can take the pointer at any moment and she goes on by herself a second
  after they let go, into the same app or not at all.
* Good, because no new permission is asked and nothing reads what the person types.
* Bad, because the check runs between events: inside a burst (events with less than `MARGIN`
  between them, such as a long text typed at once) the person's input is seen only at the burst's
  next gap.
* Bad, because input the person gave in the last second before an act (the key that sent the
  request) delays its first event by up to a second.
* Bad, because an OS that takes the desk's own event in more than 50 ms late makes it wait a second
  it did not need to.
* Neutral, because the hands-free voice control and the app verbs (`computer.do`) keep their own
  controls without hands for now.

### Confirmation

`crates/desk-computer/tests/hands.rs` runs the rule on a fake clock: waits until let go, the desk's
own input, input older than `still`, the margin, input during the rate limit, a held button, giving
up, the stop flag, the watcher's error, a computer that cannot tell, and an accessibility action.
`crates/desk-core/tests/computer/hands.rs` checks `acting`, `waiting`, `acting`, `done` on the
bridge, and that a wait after which another app is in front ends the act with nothing typed.
`apps/computer/tests/banner.test.ts` checks the banner's words and that it stays up while waiting.
By hand on a Mac: start a long act, move the mouse, and see it wait and go on.
