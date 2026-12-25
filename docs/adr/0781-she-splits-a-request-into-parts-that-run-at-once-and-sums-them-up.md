---
status: accepted
date: 2026-12-16
decision-makers: Team endue
---

# She splits a request into parts that run at once, and sums them up

Continues [ADR 0779](0779-her-work-runs-in-lines-and-a-line-that-follows-waits-in-its-session.md) (her
work runs in lines) and [ADR 0727](0727-a-turn-runs-beside-one-that-holds-the-session.md) (a turn runs
beside one that holds the session).

## Context and Problem Statement

Lines of work let a line wait for another, and let new lines run beside the others. One request can
still hold several pieces of work that need nothing from each other: "tidy three folders and sum each
up" ran in one turn, one folder after another, while five lanes stood free. The person wants such a
request split into parts that run at the same time, each a task they can see and stop, and one
answer once every part is done, on the request's own line. Who splits a request, how do its parts
run, and where is the answer made?

## Decision Drivers

* Pieces that do not need each other run at the same time; steps inside one piece stay in order
* The person sees each part under its request, "2-1", "2-2", and can stop one or the whole request
* One answer for the request, once every part ended, failed or was stopped
* Nothing waits on a command past the core's command time (300 s); every brain can do it
* Only her lines split; a part never splits again

## Considered Options

* Eris calls `desk.eris.split` with the parts; the desk runs them and, once all ended, a line that
  sums them up
* The same tool waits for every part and answers their results, and her turn sums them up itself
* The core joins: `brain.say` takes the turns a line waits for besides `after`, and runs the sum in
  the request's session

## Decision Outcome

Chosen option: "the desk runs the parts and then a line that sums them up", because it needs no
command to wait: parts often take minutes, past the 300 s a command may run, and a turn that waits
for them holds a brain session and leans on the brain to keep calling. The core join would run the sum
in the request's session, but the parts' answers live in the desk's tasks, not in the core, and the
line that sums up carries the request and every part's answer, which is what summing up needs.

* `desk.eris.split {parts: [{title, line}] (2 to 5), sum?}` (`eris/task-split.ts`) is pinned in every
  turn's tools when not all fit (`core_tools.rs`, as her progress and check). The desk ties the call to
  her task that made it (`turn.ts`, the run's slot), splits nothing for a part, for the sum or for a
  request split already, and answers at once: the parts run, end the answer with one short sentence.
* Each part is a task of the request's line (`part: {of, i}`, the line's number), said at once as a
  line of its own with no card and no voice: it names the request, its own title and that the others
  run beside it, then its line. The core runs each on a lane, as any line said while others run. Its
  calls, steps and approvals go to its task, so the panel and her light threads show it.
* The sum is a task too (`sums`, following the line), made with the parts so it waits its turn in the
  panel. Once every part ended, it is said with the request and how each part ended with its answer;
  her answer to it is said in her voice, as any answer of hers. Every part stopped: there is nothing
  to sum up.
* "2번 멈춰" stops the whole line, the parts and the sum still to come; "2-1 멈춰" and a part's Stop
  stop that part alone, and the sum says it was stopped. The panel lists the parts under the request
  with their names ("2-1" in the primary colour) and the sum after them, "next", waiting "until every
  part has ended"; while any of it runs, the request shows at work with how many parts ended.
* The first task of a line that still runs stays in the list however many tasks ended after it.

### Consequences

* Good, because independent pieces of a request run at the same time, up to six lines at once.
* Good, because each part is seen and stopped on its own, and the person gets one answer.
* Bad, because the sum runs on whichever session is free, not in the request's: it knows the parts'
  answers, not their tool results.
* Bad, because parts and the sum are lines the conversation keeps as said to her, as a protocol's steps
  are (ADR 0622).
* Neutral: a part past the free lanes waits for the conversation's session in the core, while the panel
  shows it at work.

### Confirmation

Runtime: `eris/task-split.test.ts` (parts at once in the line, the sum waits and hears each part, sum
in the desk's language, nothing summed when every part stopped, a waiting sum stopped never runs, the
command's refusals), `eris/turn-split.test.ts` (her call in a turn starts the parts and the sum is said
in her voice), `task-lines.test.ts`, `task-control.test.ts`, `task-intent.test.ts`, `tasks.test.ts`,
`shell/task-panel-lines.test.ts`, `keywords/index.test.ts`; core: `tests/tool_rank.rs` (the split is
pinned in a crowded turn).
