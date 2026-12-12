---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris says how far along she is at milestones

## Context and Problem Statement

While a task of Eris's runs, her card shows "thinking" and its steps, and nothing is said until
the end (#1322, JV-25 of epic #1289). A person who asked by voice and looked away, or who typed and
waits, cannot tell whether she is a moment or a minute from done. How does she tell how far along
she is, briefly, by voice or in text, without talking over the person or herself?

## Decision Drivers

* One short line at a milestone, never a running commentary: at most once per interval, never the
  same line twice.
* Voice when the person asked by voice, text when they typed; the room (ADR 0630) and a question
  waiting for an answer (ADR 0625, JV-17) come first.
* A count and a percentage only where the steps are really known; words otherwise.
* "How far along?" answers at any time without stopping the work.
* No change to the bridge or brain contracts; data stays on this computer.

## Considered Options

* The brain tells its plan through a desk tool, `desk.eris.progress`, and the desk paces the lines.
* The desk guesses the plan from the calls so far (rows on her card), with no word from the brain.
* The brain narrates progress in its own streamed answer.

## Decision Outcome

Chosen option: a desk tool for the plan, paced by the desk, because only the brain knows how many
steps it means to take, the desk alone knows when the person can hear a line, and an answer that
narrates would be spoken only when the turn ends.

* **The plan.** `desk.eris.progress {total?, done?, step?}` is an agent command of the runtime
  (read-only, owner `desk`). Its description asks for it in a task of three or more steps. The core
  names it in every turn that has more commands than fit (`PINNED` in `core_tools.rs`), since no
  line's words call for it. Its calls are not rows of her card. A protocol (JV-06) may call it as
  the desk's own caller; it applies to the newest task still running.
* **What counts.** Her newest turn, the work it handed to other agents (followed after her answer,
  as her card follows it), routine runs the person started (`start: person`), and protocol runs
  (ADR 0622), whose count the run tells the board as each step starts. A protocol run says each
  step itself, so the board says no lines for it; "how far along?" names its count first, even
  while one of its steps is her turn. Without a plan, the handed work's ended count, then the step
  in words, then where her card says she is, then "still on it".
* **When.** The first line after 8 s; then at most once per `desk.eris.progress.every` (15 s; 10 to
  120) and only when the milestone changed ("세 개 중 두 번째", "거의 다 됐어요"). Her answer, once it
  streams, ends the turn's lines; the handed work speaks again an interval after it. No line while
  one of her questions waits for an answer.
* **Where.** Spoken for a task asked by voice while `desk.eris.progress.voice` is on, her profile
  lets her speak, the attention state lets her voice be heard, the person neither types to her nor
  speaks; else shown. Shown means her card's working line (with screen-reader news) while her turn
  is on her card, else her caption and HUD line. The card and the HUD show the count, the
  percentage with the kit's bar (`desk.eris.progress.percent`) and the step in words.
* **Over other apps.** The HUD's progress row follows the one sharing rule (ADR 0632) through the
  veiled HUD: hidden while the screen is shared unless the person keeps it, the latest back after.
  A line said aloud is told to the room as one she said first (`attention.spoke`), so "그땐 말하지
  마" and "왜 지금 말했어?" can name it; a line only shown is not (#1390).
* **Asked.** "어디까지 했어?" and its kin in the six languages, in a short line, are answered before
  the line becomes a turn, from the talk line and from her ear: on her card while her turn runs,
  else as her line; "방금 끝났어요" for a minute after a task ended.

### Consequences

* Good, because a long task is never silent, and a short one is never interrupted (8 s).
* Good, because counts and percentages come from the brain's own plan, not a guess.
* Bad, because a brain that never calls the tool gets only words ("Safari에서 하는 중이에요"), and the
  tool takes one of the 32 tool places in a crowded turn.
* Bad, because programs the person started themselves are not followed (out of scope).
