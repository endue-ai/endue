---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A held call names its turn, and a failure says what went wrong

Amends [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md) (her questions)
and [ADR 0409](0409-a-turn-shows-its-components-and-can-be-stopped.md) (her turn's card).

## Context and Problem Statement

The person asked Eris to open NAVER in Chrome while they worked in another app. Her card said
"브라우저 · 열린 탭 목록 실패" over five lines of red English meant for her ("Tell them in one line
why…"), and "still working" for 43 minutes. The failure was over: macOS had asked, the person had
allowed Chrome, and her second call had gone through. What held the turn was her next act: the
person was typing elsewhere, so pressing cmd+t had to borrow their keyboard on a card (ADR 0830).
That card is asked at every call, so it offers no "for this conversation" answer, and the core then
left out `task`, the one field that named the turn. Without it the desk took the card for a call of
no turn: not urgent, so asked only once she rests, which she never did while waiting on it; and not
her card's, so the card went on saying she worked. Two questions: how does the desk know a held
call's turn, and what does a failed row say?

## Decision Drivers

* A call of the turn the person waits on is asked at once, whatever answers it offers
* `task` keeps its meaning for every answerer: a task answer is offered
* A failure that was overcome is not shown as one
* The person reads what went wrong, in the desk's language; the agent keeps its instructions

## Considered Options

* `perm.approval` gains `turn`, present whenever the call has a turn; `task` stays the offer
* Send `task` always and add a flag that says whether a task answer is offered
* The runtime takes any approval of Eris's with no task for her running turn's

## Decision Outcome

Chosen option: "`turn` beside `task`", because it is additive (every answerer that reads `task`
keeps working, and the Permissions app's "for this conversation" button still shows only where it
works), and it names the turn exactly, which guessing from the running turn cannot do while
several of her turns run at once (ADR 0727).

* `PermApprovalData.turn` (specs/bridge, perm.schema.json): the brain turn whose call it is, also
  when no task answer is offered. The core fills it from the thread's turn in `ask_approval`.
* `eris/ask-approvals.ts`: her own call is urgent when it names a turn by either field.
  `desktop/desk/src/shell-bridge.ts` links an approval to the turn by `turn ?? task`, so her card's
  row says it needs the person and offers Review.
* `eris/turn-model.ts`: a row counts each command's last call only. A command run again that went
  through no longer fails the row; run again and failing, it does.
* `eris/failure-words.ts`: a failed row says what went wrong in the person's words. The errors the
  desk writes are read by their words (macOS not asked yet or refused, an app not open, the keyboard
  elsewhere, the card's app or approval changed, computer use or everything stopped, a no), else by
  the code a message leads with (`<method>: <code>: …`), else the message's own sentences as written,
  without the ids and the code, and without those written for Eris (that name the person, a command
  to run or an argument to pass), at most 160 characters. A message written for the person, as endue
  AI's "This week's usage is used up. It resets on Monday.", reads whole. The words are in all six
  languages. The error's own text stays in
  the row's tooltip and is what Eris reads.
* `endue.computer.keys` reads a list a model wrote out as text (`"[\"cmd+t\"]"`) as the list: the
  schema also takes text, so the core leaves it as it came.

### Consequences

* Good, because her own held act is asked at once and her card says so, also an act that borrows
  the person's hands, costs something or closes a window.
* Good, because a row that failed then went through reads as done, and a failure that stands reads
  as one short line in the person's language.
* Bad, because the errors are recognized by their words: a core message reworded falls back to its
  own sentences until the table follows (the tests name each one), and a sentence for the person
  that names "them" is left out.
* Bad, because a command run again on another target clears the earlier failure from the row; the
  turn's log and her answer still say it.
* Neutral: an approval asked at every call still waits as long as the person takes (ADR 0725); a card
  answered after the app or the approvals changed still sends nothing, now said as such.

### Confirmation

`crates/desk-core/tests/approval_tools.rs` (a restart in a turn names the turn, offers no task),
`packages/runtime/src/eris/ask-approvals.test.ts` (asked at once while she thinks; another agent's
call waits), `desktop/desk/src/shell-bridge.test.ts` (linked by `turn`),
`packages/runtime/src/eris/turn-model.test.ts` (run again), `failure-words.test.ts` (each error, six
languages), `apps/computer/tests/tools.test.ts` (keys written as text).
