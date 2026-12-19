---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Keep a spoken task number until the work ends

## Context and Problem Statement

A delegation receipt can precede the last worker by minutes. A cut word could stop the
newest turn before the recogniser finished naming an older task. A split could lose early
answers when unrelated turns filled the recent list.

## Decision Drivers

* Stop or correct only the work the person identified.
* Keep approvals, access and the limit of four concurrent workers.
* Preserve evidence for the summary without keeping prompts in the timing counters.

## Considered Options

* Keep using the newest turn and let the next model call reconstruct the intended target.
* Keep the task open through its workers and wait for the exact split group and its sum.

## Decision Outcome

Choose the second option. The desk keeps the original sentence when a cut can name a task.
A queued assignment can change in place. A running read-only local assignment can change
only after its run confirms a stop. It keeps the same dependency object. A late success
cannot unlock its dependants. A running write needs a separate decision before repeating it.

A remote input question or a baton review releases its execution place. Answers reacquire a
place, and remote events use the returned run id when available. A follow-up after a split
or delegation waits on the request, including its checks. A failed, missing or stopped part
prevents a successful count and blocks the follow-up.

### Consequences

* Each active line retains its parts until it ends. Summaries share the bridge text budget
  across parts and workers. The desk keeps bounded extracts with assignment labels.
* The desk cannot cancel a remote run already under way. It can stop queued dependants.
* The first-action timer starts at the last speech frame and ends at a non-coordination tool
  step or observed worker start. The request timer includes waits and ends at final status.
  A tool step can still fail. These timings measure neither correctness nor device latency
  in the scripted tests.

## More Information

See #1732 and ADRs 0612, 0666, 0728, 0762, 0779 and 0781. Run the runtime tests in
`packages/runtime/src/eris/voice-workers.test.ts`, `turn-split.test.ts` and
`delegation-waiting.test.ts` with the scripted recogniser and workers.
