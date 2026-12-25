---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# The talk line goes to an agent, agents float on the desk, and an agent at work links to what it looks at

Replaces the address, the chip and the link of ADR 0407. The pill's sizes, rows, keys and grip in
ADR 0407 stay as they are. Continues ADR 0254 (Eris rests in the talk line), ADR 0271 (the windows
Eris is at glow) and ADR 0110 (local agents).

## Context and Problem Statement

Under ADR 0407 the talk line followed the window in use. Its chip named that window ("→ Network"),
and a dashed link joined the pill to it. The brain was told which window the line was about. In
use this read the wrong way round. The line looked as if it went to the window, though a window
never answers: an agent does. A window was named even when the person only wanted to talk to Eris.
There was also no way to keep a second agent in view and talk to it as easily as to Eris.

Who does the next line go to, how is that agent shown and chosen, and what does the dashed link
mean?

## Decision Drivers

* A line goes to someone who answers: Eris, or an agent the person called up
* Choosing an agent is one press, and the chosen one is visible where the person types and on the
  desk
* The dashed link shows what an agent at work is looking at, not where a line will go
* Nothing new moves on its own except the star (the design system's one moving thing)
* The compositor draws every link, whichever face it leaves from (ADR 0205)

## Considered Options

* Keep ADR 0407's window address and add agents to its cycle
* An agent address only: the talk line goes to Eris or to an agent floating on the desk, and links
  belong to agents at work
* A separate composer for each agent, inside its own window

## Decision Outcome

Chosen option: "an agent address only", because it matches who answers. It keeps one talk line,
and it gives other agents Eris's place on the desk.

* **The address** (`shell/talk-address.ts`) is `eris` or an `agent`. `DeskState.talkTo` holds the
  agent's view (`local:<id>`, `agent:<id>` or `endue-agent:<id>`), or null for Eris.
  * It is the agent only while that agent's profile floats and the agent is still known; otherwise
    it is Eris.
  * The window in use never changes it. The brain is no longer sent `BrainDesk.about`; the desk
    snapshot is sent as before.
* **Profiles float** (`shell/agent-floats.ts`, `floats.css`). A press on an agent in the agent bar,
  its overflow list, the endue rows, or the talk line's list floats its profile beside its row and
  chooses it. The bar's press still opens the agent's window too.
  * The profile is a 44 px face (the program's mark, the endue picture, or the initial) with the
    name on a card under it.
  * The chosen profile is outlined, a waiting one has the warning ring, and a working one has the
    star at its corner, twinkling (still under reduced motion).
  * A press on a profile chooses it and opens the line with the caret in it.
  * A double press, or its open button, opens the agent's window. Its close button puts the profile
    away, and the line goes back to Eris if it went there.
  * A profile can be dragged anywhere, and it stays where it was put.
  * In compositor mode each profile is a system part, `desk.floats`, one box each.
* **Choosing.** The talk line's list shows Eris first, then every agent. A press on Eris's figure
  chooses Eris. Backspace in the empty field, or the chip's ×, goes back to Eris. `Alt+Up` cycles
  Eris, then the floating agents.
* **The chip** names the chosen agent with its face ("To Claude Code"), and is hidden for Eris. With
  an agent chosen, the rest hint is hidden so the name is not said twice; the launch button still
  says "Talk to <name>". The placeholder reads "Write to <name>".
* **A line to an agent** never reaches `brain.say`.
  * A local agent gets `desk.agents.ask` (ADR 0099). Its screen opens first if it is not showing.
  * Any other agent gets the `desk:talk-agent-line` event. If nobody takes the line, it is given
    back, the agent's window opens, and the desk says to write there.
  * The sent line's trail flies to the chosen profile, else to Eris (ADR 0408).
* **Links** (`shell/agent-links.ts`) leave from a face, never from the talk line.
  * Eris links, while she is out of the pill, to each window she uses on the desktop in front
    (ADR 0271).
  * A floating agent links, while it works, to the window showing it on the desktop in front.
  * A round face sends its link from its rim, facing the window.
  * In the page each link is an SVG, laid again for 600 ms after a change and then left still. In
    compositor mode the page marks each face with `data-link-windows`, and the report carries
    `talkLinks: [{ window, from, round, lit }]`; the compositor draws each to its window as drawn.
  * `desk.shell.talk-link` keeps its values: `off` hides every link, and `always` and `hover` both
    show them while an agent works.
* **Eris's sub-agents.** Her moons are the sub-agents' faces, upright on the orbit. Hovering her, or
  focusing her with the keyboard, shows a card listing who works with her, on what, and for how
  long (`eris/fleet.ts`, `eris/faces.ts`, `eris/fleet-card.ts`). Up to six rows, working ones
  first, then "And N more". The card takes no pointer and no focus.

### Consequences

* Good, because the line goes to whoever answers, and the person sees who that is in two places.
* Good, because several agents can be kept in view and spoken to in turn, without opening their
  windows.
* Good, because the link now says something true: what an agent at work is looking at.
* Good, because one report field draws any number of links, so Eris and every working profile link
  at once in the real app.
* Bad, because "this window" is no longer named to the brain. A line that needs a window has to say
  it, or the brain reads the focused window from the desk snapshot, as before ADR 0407.
* Bad, because a profile over a window covers part of it until it is dragged away or put away.
* Neutral: a delegated local helper now counts as one moon, not two (the helper and its run).

### Confirmation

* `shell/talk-address.test.ts`, `shell/agent-floats.test.ts`, `shell/agent-links.test.ts`,
  `shell/TalkChrome.test.ts`, `shell/Composer.test.ts`
* `eris/fleet.test.ts`, `eris/fleet-card.test.ts`, `eris/scene.test.ts`, `eris/Eris.test.ts`
* `desktop/desk/src/compositor-system.test.ts`; `compositor_window/talk_link_tests.rs`,
  `report.rs` and `draw_resize_tests.rs`
* `packages/runtime/e2e/talk-address.spec.ts`, `trail.spec.ts`, `eris-fleet.spec.ts`

## More Information

The name `talk-link` stays for the setting and the CSS classes, so a stored setting stays
someone's.
