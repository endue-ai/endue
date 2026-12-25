---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A line that only presses something goes without the brain

Builds on [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md) (a short line takes the
cheapest path first) and [ADR 0976](0976-several-steps-in-an-app-go-in-one-call-each-found-by-its-words.md) (a
step is found by its words). Changes [ADR 0444](0444-a-spoken-command-is-the-persons-own-act.md) (what a spoken
press comes to where nothing is called so).

## Context and Problem Statement

"크롬에서 로그인 눌러" says all there is to say: what to press, and where. It still went to Eris's brain,
which asked for a press and, told what came of it, said so: two answers of some 4.4 seconds each. The quick
path of ADR 0472 knows the computer's own switches and the apps it can open, and no button. How does such a
line run at once, while a wrong press stays worse than a slow one and what asks the person goes on asking?

## Decision Drivers

* Between the line and the press only the window is read
* A line that may ask for more than one press now is not half done
* A name on a page is the page's word, not the person's
* What was tried in vain is not paid for twice

## Considered Options

* The grammar reads what is pressed, and the computer app's `steps` finds it by its name, as Eris's act
* The same as the person's own act, which ADR 0472's other commands and a spoken press in hands-free use are
* The decision model reads every line first

## Decision Outcome

Chosen option: "The grammar reads what is pressed, and `steps` finds it, as Eris's act". It needs no network and
no scored threshold, and the approval level the person gave her holds for what the page calls "Next".

* **What is read** (`desk_spoken::press`, six languages): the control's name or the keys ("엔터", "Cmd+S"), the
  running app the line names, and whether the words can mean only that press, made now. An app goes by the name
  it runs under and by those its connector knows, so "크롬" is Google Chrome; "크롬 열어 줘" profits too.
* **A plain press is made at once** (`core_press.rs`): one step of `endue.computer.steps`, in the app that is
  named or else the one in front. Her light, the card for what sends, pays or deletes, the record, undo and the
  stop are those of any act of hers. Where nothing is called just that, the decision model is asked which
  control is meant, as for any step.
* **A line with a word for a place, a time, a condition or one more thing** ("저장하고 닫기 눌러") may be a name
  all the same. The decision model reads the line first, as it did. If it picks nothing, only what is called
  exactly so is pressed ("Save and close").
* **Not everywhere.** The desk's own windows, and the apps the person keeps to themselves (password managers,
  banks, their two lists), are left to the brain and its rules, as before.
* **What she says** is the control's name on the screen and whether anything changed, in the line's language. A
  no on the card ends the turn: she says that she did not press it.
* **What came to nothing** goes to the brain with the line: what was asked, what the app answered and the window
  as a look shows it, whose numbers hold in that turn. It goes on from there. With "what I look at" switched
  off (`desk.eris.context`) it is told nothing of it.
* **The decision model may pick a press** for what the grammar does not read ("이 상품 장바구니에 담아 줘"):
  `computer.press` is a row of the catalogue. The person's words then say which control is meant. The app
  counts only when the model is sure of it, or sure that the line names none.
* **Hands-free use** presses by name itself. Where nothing is called so it said "not found"; now the line is
  Eris's, and takes this path.

### Consequences

* Good, because such a line costs a look at the window and the press, and no answer of a brain.
* Good, because it works beside any brain, and with none signed in.
* Bad, because a press that finds nothing waits about a second before the brain hears the line. The look it
  was given makes up for part of that.
* Bad, because the words that say more than a press are a list. A line with one that is missing is read as a
  name; the decision model's "none of these" is told to refuse what asks for two things or a later time.
* Bad, because the brain's session does not know of the press in the next turn, as of every quick line
  (ADR 0472).

### Confirmation

`desk-spoken` `tests/press.rs` (the lines, in six languages), `desk-intent` `tests/read.rs` and `catalogue.rs`,
`desk-core` `tests/press_line.rs` (what runs, what asks, what the brain is told), `desk-handsfree`
`tests/pointing.rs`, `apps/computer/tests` `called` and `steps`.

## More Information

The desk's log says how long each took (`press took … ms`, channel `brain`). The questions to the decision
model changed with the new row, so they are scored as they are now; until then it answers in no language. The
waits for her light and for the record before an act are not touched here.
