---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Her closing words come with the last act, and end the request once it stands

Amends [ADR 0671](0671-before-she-says-done-eris-checks-each-part.md) (after an act her words wait for her check).
Builds on [ADR 0976](0976-several-steps-in-an-app-go-in-one-call-each-found-by-its-words.md) (several steps in one
call). Beside [ADR 0801](0801-her-end-check-asks-the-decision-model-first.md), which spares the check where the
decision model is sure.

Amended by [ADR 0993](0993-her-check-brings-her-answer-and-ends-the-request.md): the argument is `thenSay`, words come
with her check too, and `DESK_ENDUE_CLOSING=on` asks for them with her last act.

## Context and Problem Statement

A request that takes one act on the screen takes three answers of Eris's brain: the act, her check of it, and the
words that say it is done. An answer takes 4.4 seconds in the middle on a Mac's log, the act itself some 10
milliseconds. For a plain act the last two decide nothing: it came out, the window shows nothing odd, and what she says
was known when she asked for it. How does such a request end with the act, while she still never says that something is
done which is not?

## Decision Drivers

* A plain request costs one answer of the brain
* She does not say "saved" over a window that asks whether to replace the file
* What only the screen can tell is still read before she speaks
* What the desk asks the person, and what they can stop, stays as it is

## Considered Options

* The closing words come with the steps, as an argument
* A tool that ends the request, called beside the last act
* The desk words the end itself, from what the steps did
* The check stays, and only the decision model may spare it

## Decision Outcome

Chosen option: "the closing words come with the steps", because she writes them where she already knows them, in the
one call she makes: 36 of 38 answers that used the computer held a single call, so a second tool beside it would
hardly come. The desk knows which acts it did and not what they were for. The decision model spares one answer of the
three, once it is scored.

* **The argument.** For a turn on the person's own line the core offers `endue.computer.steps` with `finalAnswer`
  (`conversation/closing.rs`): one or two short sentences for the person. She leaves it out when only the screen can
  tell, as whether a sign-in went through or what a search says, and when more of the request is left. It is the
  core's own: the app never gets it, and its declaration is as it was.
* **When the words count.** They came with the answer's last act, and every call before it in that answer acts too: a
  brain that reads something beside the act wants to see it.
* **What has to stand** (`settled`, `apps/computer/ui/settled.js`). Every step came out and changed something. The
  window stands still. No sheet, dialog or alert is open in it, and no more menus, popovers or progress signs than
  before the first act. No act brought words of trouble, of something still going on or of a question, in the desk's
  six languages, not even for a moment. Words on buttons, fields and list rows do not count, nor what was there
  before. More than twelve new lines at once are another page, of which only the name is judged.
* **Then they are said** and the turn is over, with no check and no further answer. The brain's conversation keeps
  the call, its result and the words as her answer, so the next line finds them (`Brain::end_turn`).
* **In any doubt they are not.** The result tells her so, and the turn goes on as ever: she reads the window, checks
  and answers. So it does where the brain does not take the end.
* **For a brain that keeps its conversation itself**: endue AI's models in the desk's own loop. Claude Code and Codex
  keep their own, and `specs/brain` has no such message.
* **Off until it is measured** (`DESK_ENDUE_CLOSING`). It is turned on when no errand and no computer task that is done
  without it in both runs fails in both with it, and wrong acts and needless stops are no more. Eight errands are new
  for it (`docs/qa/eris-errands.md`): three that one call does, two where the app asks or complains, and three that only
  the screen or a second app can end. A report now counts the brain's answers.

### Consequences

* Good, because what the steps do comes with one answer instead of three, some nine seconds less by the median above.
* Good, because in doubt nothing is lost: the turn costs what it did.
* Bad, because the desk goes by the words it knows. A red border, trouble told in another language or in words not on
  the list, and a page that merely stays as it was pass for done, and then only she could have told.
* Bad, because the words are written before the act. They cannot say what came of it.
* Bad, because every such turn carries the argument's description, some 200 tokens, which the brain reads from its cache
  after the first answer.
* Neutral, because a line the desk runs by itself never reached the brain, before or now.

### Confirmation

`apps/computer/tests/settled.test.ts` (the words in six languages and plain ones that only look like them; a sheet, a
menu, a spinner, a message that came and went, one that was there before, another page, an act that changed nothing);
`crates/desk-core/src/conversation/closing_tests.rs` and `crates/desk-core/tests/closing_words.rs` (one answer, no check;
words with an earlier act, beside a read, beside a word on the way; a failed act, an unsettled window, a stopped turn, a
line that is not the person's, a brain that refuses, a lease that ran out);
`crates/desk-brain-local/tests/closing.rs` (what the conversation keeps, two results at once, an old turn, a full
window); `crates/desk-core/tests/errands_closing.rs` (the errands by a scripted brain that gives its words well, and too
early).
