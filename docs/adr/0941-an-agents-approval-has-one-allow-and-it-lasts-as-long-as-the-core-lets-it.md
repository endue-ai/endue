---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# An agent's approval has one Allow, and it lasts as long as the core lets it

Supersedes [ADR 0641](0641-an-agents-approval-card-has-three-answers-and-no-lasting-one.md). Amends
[ADR 0623](0623-spoken-approvals-take-the-cards-answers-and-not-her-own-voice.md) (nothing spoken gave
a lasting grant) and [ADR 0786](0786-her-own-send-counts-down-instead-of-asking-for-the-number.md)
(her send's countdown) and [ADR 0921](0921-her-question-card-on-the-talk-line-answers-with-a-press.md)
(its "For this conversation" button goes: a yes already covers the conversation). Follows
[ADR 0917](0917-a-permission-prompt-has-two-answers-and-allow-lasts.md).

## Context and Problem Statement

ADR 0917 gave the permission prompt one Allow that lasts. An agent's held call (`perm.approval`: a
send, a delete, a command line, a click in another app) still asked how long: its card offered Allow
for this conversation, Allow once and Deny; a yes said to Eris allowed once; an endue agent's question
showed its go-ahead beside "Always allow for this agent". So the same call came back in the next
conversation, and the person had to choose between two ways to allow each time. The person asked for
one Allow here too, sends and deletions included.

## Decision Drivers

* One way to allow, on the card, in words and on an endue agent's question.
* What the core keeps asking every time stays asked every time: the core, not the answer, decides
  what can last.
* Silence is not a yes: a countdown nobody stopped never gives what a yes gives.
* Anyone can speak: a voice in the room, a video or a web page can say "yes", and the voice check
  (ADR 0613) covers only a tier 3 number. A lasting grant takes a press.
* A lasting grant must not reach further than the call the person saw: the core keeps a program
  run's always grant by its program alone, so for a shell one Allow would let every later line through.
* Every lasting grant can be taken back, and Deny stays the focused, safe answer.

## Considered Options

* One Allow that answers the longest answer the core offers for the call.
* One Allow that always answers `once`.
* Keep three answers (ADR 0641).

## Decision Outcome

Chosen option: one Allow that answers the longest answer the core offers. That is `always` where the
approval names the always grant it would keep (`always`, ADR 0464), else `task` (the rest of the
conversation) where it has a task, else `once`. What the core asks every time (a calendar invitation
or deletion, a work line its level asks for, a restart, shut-down or log-out, an act on the computer
in no known app, quitting apps) offers neither, so its Allow is for that call alone, and the card says
so. The cap of an agent's allowlist still refuses an always grant it does not allow. Two limits sit on
top of the core's:

* Words never give a lasting grant. A yes, a tier 3 number and "only for this conversation" answer
  `task`, or `once` without a task, whatever the core offers; so do the island's Allow (ADR 0920) and
  the talk line card's (ADR 0921), which type her yes word. Only a press of the Permissions card's
  Allow keeps an always grant.
* Allow of a program that runs whatever its arguments say never keeps an always grant: shells
  (`sh`, `bash`, `zsh`, `fish`, `pwsh`, `cmd` and the like), interpreters (`python*`, `node`, `deno`,
  `bun`, `ruby`, `perl`, `php`, `lua`, `osascript`, `swift`) and the programs that start another
  (`env`, `sudo`, `doas`, `su`, `xargs`, `nohup`, `nice`, `timeout`, `time`, `exec`, `command`,
  `eval`, `npx`, `bunx`, `pnpx`). Their Allow answers `task`, or `once`. The list names the gravest;
  it is not a sandbox, and a program missing from it keeps the core's rule.

* The card: Allow (primary, "Recommended") and Deny, focused. The line over them says how long Allow
  lasts for this call. "Allow all N" answers each card as its own Allow would.
* In words: a yes, a tier 3 number and "only for this conversation" answer `task`, or `once`
  without a task; the talk line lists one yes. Her own send's countdown, when it runs out, allows that
  one call.
* An endue agent's approval: its go-ahead carries `always` where the question offers it, and the line
  under the buttons says for how long and where to revoke it; "Always allow for this agent" is gone.
* `perm.approve` and `studio.chat.answer` keep every answer in the contract; only the choices shown
  change. The card's rule is one function (`allowAnswer` in `apps/permissions/ui/approval.js`); Eris
  never asks the core for more than the conversation (`packages/runtime/src/eris/ask-approvals.ts`).

### Consequences

* Good: one answer to give, and a call the person allowed does not come back next conversation.
* Good: the core's every-time list and the allowlist cap still bound what Allow can keep, a voice
  that is not the person's cannot leave a lasting grant, and a shell is asked again next conversation.
* Bad: an Allow on a send now keeps an always grant for that command; the person revokes it in
  Permissions, and the approval level `every` does not ask again under it.
* Bad: a yes said to Eris and a press of the card can differ: the card's Allow may last where her yes
  covers the conversation.
* Bad: the list of programs that run anything lives in the app, not the core; another answerer (the
  desk socket) can still answer `always` for one. Moving it into the core's `always_scope` is the
  follow-up.
