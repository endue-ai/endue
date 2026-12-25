---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Before she says a task is done, Eris checks each part of the request

## Context and Problem Statement

A turn of Eris's ends when the brain stops talking, whether or not every part of what the person
asked was done (#1323, JV-26 of epic #1289). Asked "add milk to the shopping note and dry cleaning
to my to-do note", a brain that wrote the first note and said "done" left the person to find the
gap. The person asked for a last check against the request before she says she is done, and for her
to say plainly what is missing ("제목은 바꿨는데 첨부는 못 했어요"), never "done" while a part is.

## Decision Drivers

* Only the brain knows the parts of the request and what its tools answered.
* The desk alone can make sure the check happens before her words reach the person, whatever the
  brain (endue AI, a local model, Claude Code, Codex).
* Short commands and turns that only read must stay as fast as they are.
* The person sees what was checked, and the quality page counts how often a check found a gap
  (ADR 0665).

## Considered Options

1. A rule in the brain's prompt only.
2. A desk tool for the check, and the core holding her words after a change until she calls it,
   asking once when she does not.
3. The desk matching the parts itself from the line and the tools' answers.

## Decision Outcome

Chosen option: 2, because the brain does the matching it alone can do, and the desk makes it happen
before she speaks, shows it and counts it. A prompt rule alone (1) is followed or not; the desk
cannot split a request into parts or judge a tool's answer by itself (3).

* **The tool.** `desk.eris.check {parts: [{part, state: met | fixed | missing, evidence?}]}` is an
  agent command of the runtime (read-only, owner `desk`, `eris/check.ts`). Its description asks for
  it before saying a task that changed something is done, and again after fixing a part. It answers
  how many parts are missing and what to say: name each missing part plainly, never that the task
  is done, and end with one short sentence on what was checked. The core names it in every crowded
  turn (`PINNED`, as ADR 0670's progress tool).
* **What is checked.** A turn that called a command not marked read-only (computer control, files,
  delegation) changed something (`Tools::acted`, `Core::changes`). A turn that only read is not
  checked. Short commands take the quick path (ADR 0472) and never reach the brain.
* **Her words wait.** From the first call that changes something until her check, the core holds
  her words (`Sink::hold`): she may say what she is about to do before it, not "done" after it. Her
  check lets them go.
* **Asked once.** A brain that answers after a change without checking is asked once more, in the
  same session with the same tools, as `LAST_ANSWER` is (ADR 0459): the desk's `CHECK_LINE`, then
  the person's line. The words it answered first are taken back unsaid. It may fix a missed part
  (one more call) and check again within the turn's steps. A brain that still does not check has
  its words go through; when it cannot be asked, the words it had stand.
* **On her card.** The parts show under her answer with their state (met, fixed, missing), a later
  check of a part replacing the earlier one; the tool makes no row. It stays with the ended turn.
* **Counted.** A turn with a check counts `check.done` once, and `check.gap` once when a part was
  fixed or missing; the quality page holds the share of checks with a gap to at most 10%.
* **The switch.** `desk.eris.check` (on by default), in Settings › Eris voice › Progress. Off, the
  core leaves the tool out of the turn and nothing is held or asked.

### Consequences

* Good, because she never says "done" for a turn that changed something before checking it, and a
  missed part is fixed or named.
* Good, because the errands now play the check on every errand that changes something, so a real
  brain's run (`just eval-eris`) shows it too; `notes-two-lists` shows a missed part caught.
* Bad, because a brain that does not check on its own costs one more turn after a change, and her
  last words come a little later; a brain that follows the tool's description does not.
* Bad, because the check is as good as the brain's reading of the tools' answers; work handed to
  other agents is checked only as far as they report (out of scope).

## More Information

#1323. The scripted brain's check script and `answer-lacks` are in `docs/qa/eris-errands.md`.
Progress lines are ADR 0670; the counts and the quality page are ADR 0665.

Amended by [ADR 0993](0993-her-check-brings-her-answer-and-ends-the-request.md): her answer comes with the check, which
ends the turn when no part is missing, and what she did tells her so.
