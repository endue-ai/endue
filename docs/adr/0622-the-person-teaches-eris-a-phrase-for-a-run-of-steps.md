---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# The person teaches Eris a phrase for a run of steps

Builds on [ADR 0620](0620-one-phrase-stops-everything-and-holds-routines.md) (stop everything),
[ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md) and
[ADR 0623](0623-spoken-approvals-take-the-cards-answers-and-not-her-own-voice.md) (answers in words),
and [ADR 0640](0640-the-persons-macos-shortcuts-are-commands-in-the-tier-they-pick.md) (a shortcut's phrase
before the grammar).

## Context and Problem Statement

People want to say one phrase ("작업 모드") and have Eris do several things in order: open an app,
start a routine, hand a task to an agent (#1275, JV-06 of #1289). The desk had the parts (spoken
commands, routines, her delegation queue) but no way to teach such a phrase, and routines could not
be started by voice. Where does a phrase live, how is it taught, what runs each step, and what
happens when a step fails, everything is stopped, or the phrase says what a built-in command says?

## Decision Drivers

* Taught in words and confirmed in words, as approvals are (ADR 0621); no buttons needed
* Each step goes the way it would go if the person asked for it alone, with the same checks
* Stop everything stops a run between steps; a failed step stops it unless the person said otherwise
* Nothing that cannot be taken back runs without the number (ADR 0444)
* Data stays on this computer for now

## Considered Options

* Hands-free `Learned` phrases in the core (up to 16 grammar steps, kept in memory lessons)
* Protocols in the runtime: a desk setting, steps run through her turn, routines and her queue

## Decision Outcome

Chosen option: "protocols in the runtime", because only the runtime reaches all three kinds of step
(a line for her, a routine, an agent's task) and her questions; `Learned` stays as it is.

* **Where.** The desk setting `desk.eris.protocols`: up to 50 `{ phrase, steps, wins? }`, a phrase
  under 60 characters, 1 to 16 steps; a step is `{ kind: "line", text }`, `{ kind: "routine", id,
  name }` or `{ kind: "agent", source, agent, name, task }`, each with `goOn?`.
* **Teaching.** "작업 모드라고 하면 터미널 열어, 그리고 codex에게 테스트 돌려 달라고 해", "when I
  say work mode, …" and the like in the desk's six languages. Steps split at commas and "그리고 /
  then / それから / 然后 / puis / dann"; a step naming a routine with a run word is that routine,
  one naming an agent first is its task, anything else is a line for her; "실패해도 계속" / "even if
  it fails" lets a step go on. She reads the steps back and keeps the phrase on a yes. Her own words
  (yes, no, stop, …) can never be a phrase.
* **Clashes.** Before keeping a phrase she asks the core (`desk.voice.knows`, registered and
  answered by the core for the desk alone) whether it is a built-in spoken command or a chosen
  shortcut's phrase, and checks the routines' names. A clash is refused unless the person ends the
  teaching with "그래도 이걸로" / "use mine anyway"; such a phrase is kept with `wins`, and the core
  hands a spoken line that says it to Eris before the grammar, as it does a shortcut's phrase.
* **Running.** A line that is a phrase (with endings such as "시작해 줘" or "please") runs its steps
  one after another: a line through her turn as a typed line goes (`brain.say`, whose short-line
  path runs a spoken command with no brain, ADR 0472), a routine through `desk.routines.run`, a task
  through her delegation queue. She says each step as it starts ("작업 모드 2/3: …") and how the run
  ended. Before each step the run checks for a halt; a failed step stops the run unless it may go
  on; a line step that sends, pays, publishes or deletes asks first, with the number, and a no stops
  the run. Nothing that ran is undone.
* **Routines by name.** "<routine name> 실행" / "run <name>" starts that routine; two routines with
  one name are not guessed between.
* **Where a line stops.** Her waiting question, then her waiting offer, then a line about her
  promises (ADR 0650), then a phrase, a teaching or a routine's name: `takeLine` (`line-hooks.ts`)
  for a typed line, `answerSpoken` (`ask-mount.ts`) for a spoken one.
* **Settings.** Settings › Eris voice › Your phrases lists them, one step per line, to edit, add and
  forget; an edit or a new phrase is kept only as a teaching would be, with "Mine wins" for a clash.

### Consequences

* Good, because one phrase does what took several requests, taught and confirmed in words.
* Good, because each step keeps its own checks: grammar tiers, approvals, halts, the number.
* Bad, because a phrase kept without winning that a built-in command later also says runs the
  protocol when typed and the command when spoken, until the person lets it win.
* Bad, because a step's failure is what its own path reports: a line her turn answered with a reason,
  a routine that would not start, a queue that did not take the task. A step that "ran" but did
  nothing useful is not caught.
* Neutral, because a run says each step as it starts ("작업 모드 2/3"), and "how far along?" (ADR
  0670) names the run's count from her progress board, which follows each run (#1322).

### Confirmation

`packages/runtime/src/eris/protocols.test.ts`, `protocol-teach.test.ts`, `protocol-run.test.ts`,
`line-hooks.test.ts`, `packages/runtime/src/settings-ui/eris-protocols.test.ts` and
`crates/desk-core/tests/protocol_lines.rs`. By hand on the Mac: teach a phrase by voice, run it,
and say "전부 멈춰" during a run.

## More Information

Hands-free `Learned` phrases (desk-handsfree, from memory lessons) are unchanged and run before
protocols for spoken lines when they match. "되돌려" right after a run takes its steps back as one
(ADR 0655, #1395).
