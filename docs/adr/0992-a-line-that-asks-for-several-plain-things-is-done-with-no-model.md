---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A line that asks for several plain things is done with no model

Builds on [ADR 0985](0985-a-small-act-asked-for-in-everyday-words-runs-with-no-model.md) (a small act),
[ADR 0984](0984-an-app-is-opened-by-its-name-with-no-model.md) (an app),
[ADR 0987](0987-a-site-is-opened-by-its-name-and-searched-with-no-model.md) (a web page) and
[ADR 0977](0977-a-line-that-only-presses-something-goes-without-the-brain.md) (a press).

## Context and Problem Statement

"크롬 닫아 줘" and "슬랙 열어 줘" are each done in a fraction of a second. "크롬 닫고 슬랙 열어 줘" was a line of its
own that no reader knew, and so it went to Eris's brain: some 4.4 seconds for an answer, and three or four answers
until both were done and said. People ask for two or three things at once all the time: "와이파이랑 블루투스 꺼 줘",
"copy in Chrome and paste it into Slack", "네이버 열고 로그인 눌러".

How does the desk read such a line, and when may it begin without knowing how it ends?

## Decision Drivers

* As fast as the acts themselves, and beside any brain
* Half of what was asked is worse than a slow whole: nothing begins that is not sure to its end
* What is read as one thing today stays one thing: "저장하고 닫기" is a button, "Google Maps and Drive" may be a search
* Ordinary talk, which has as many "and"s in it, must not get slower

## Considered Options

* The line is cut where its language joins two requests, and each part is read as a line of its own
* Rules for pairs of acts, written down as the single ones are
* The decision model reads the parts
* The brain gives all calls in one answer (it does already where it wants to, ADR 0776)

## Decision Outcome

Chosen option: "the line is cut, and each part is read as a line of its own". Whatever one line can ask for, a line of
several can then ask for too, in all six languages, with nothing written down twice. Pairs would be thousands. The
decision model can take a part later, where the words alone do not say what is meant. The brain's one answer still
costs that answer.

* **What is read** (`desk_spoken::several`). A line is cut at the words that join: "닫고", "연 다음에", "이랑", "and
  then", "それから", "再", a comma. What a part leaves out comes from the one beside it: "와이파이" in "와이파이랑
  블루투스 꺼 줘" takes "꺼", and "Slack" in "open Chrome and Slack" takes "open". Korean verbs are put back as they
  ask: "내리고" is "내려". It is several things only if every part is one, so a line that asks for anything more is
  none. The fewest parts count, and a line that may be cut into so many in two ways that mean different things is the
  brain's.
* **What it is not.** A question about it ("크롬 닫고 슬랙 열었어?"), the same thing twice, and a name to press or words
  to search for that would come from the part beside it: "이름이랑 주소 눌러 줘" says no two buttons. A line that one
  reader takes whole stays one, but a search whose words ask for something themselves is the brain's: "search YouTube
  for cats and turn off the wifi".
* **Where each is done** (`core_several_plan.rs`): in the app its part names; else where the last thing was done; else
  in front. What was just opened is waited for, ten seconds at most, and only what moves about in a window is done in
  it: a new tab, a scroll, a place on the screen, a press. Two pages open in the computer's browser, because the
  desk's own shows one. All this is told before anything is done, with every app looked up, so a line that is not sure
  from end to end is the brain's whole.
* **What the brain gets because nobody can be sure**: a second thing in a window that was just closed; two windows in
  one place; a paste that names no place, after a copy; anything after the screen is locked; an app said last that may
  be meant for the parts before it too ("go back and reload in Chrome", with another app in front).
* **One after the other**, each as a line of its own would be: the person's own act or hers, with her light, her record
  and her asking where an act has a cost. Presses that follow one another are one call of `endue.computer.steps`, with
  the app or the page opened just before as its first step.
* **It ends early** where the person stops the turn or says no to an act ("거기까지만 했어요."). Where an act comes to
  nothing the brain takes the turn over. It is told what is done, what was tried and what that answered, and that it
  must do none of it again.
* **She says one thing at the end**: "다 했어요.", or that she could not see of one of them whether it worked. For that
  the answer of `endue.computer.steps` has `doubted`: the steps before the last whose act changed nothing she could
  see.
* **What it costs.** Of a line of up to 200 characters, six places to cut and five things, at most 80 texts are read.
  The ways to ask are looked up by the letters they begin and end with, and the grammar's rules are made ready once,
  which made reading one text six times faster in Korean: a line of two acts takes 0.3 ms, talk under 1 ms, and talk
  with six such places in it 8 ms at most, measured on a test build.

### Consequences

* Good, because two or three plain things take as long as doing them: no answer is waited for.
* Good, because each new way to ask for one thing is at once a way to ask for it beside others.
* Good, because every single line is read faster too.
* Bad, because a line of which one part needs the brain is the brain's whole, also the part the desk could have done.
* Bad, because what was done stays done where a later part fails or is refused. The brain is told, and "거기까지만
  했어요" says it, but nothing is taken back.
* Bad, because the brain's session does not know of it in the next turn, as of every quick line.
* Neutral, because "both" and "all of them" ("둘 다 닫아 줘", "把 … 都关掉") are not read yet.

### Confirmation

`crates/desk-spoken/src/several/tests.rs` (lines as people put them in six languages with what each asks for, what is
none, two ways to cut, how often talk is asked about), `several/asked.rs` (Korean verbs),
`crates/desk-core/tests/several_line.rs` (which app each is done in, an app that takes its time, presses in one call, a
no, a stop, a failure and what the brain is told then, a button that is called so, the screen locked last),
`apps/computer/tests/settled.test.ts` (`doubted`).
