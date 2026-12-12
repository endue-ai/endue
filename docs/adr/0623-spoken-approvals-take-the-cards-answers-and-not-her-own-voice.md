---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Spoken approvals take the card's answers, and never her own voice

Amends [ADR 0621](0621-eris-asks-for-approvals-and-the-person-answers-in-words.md). Follows
[ADR 0641](0641-an-agents-approval-card-has-three-answers-and-no-lasting-one.md).

## Context and Problem Statement

ADR 0621 let the person answer Eris's questions in words: yes, no, later, a change, or the number.
The approval card now has three answers (Allow once, Allow for this conversation, Deny), and people
asked for approvals to stay simple (#1314, JV-17b of #1289). A spoken answer can also come from the
wrong mouth: her own question played from the speaker, a TV, or a word said to cut her off. Which
answers does a spoken approval take, and when does a heard line count as one?

## Decision Drivers

* The same answers by voice as on the card, and no lasting grant by voice
* What cannot be taken back still needs the number (ADR 0444)
* Her own voice, heard back, never answers
* A late or stray line does not approve what the person no longer has in mind

## Considered Options

* Keep ADR 0621's answers and add a speaker check later
* The card's three answers, a short window after the question, and her own question dropped

## Decision Outcome

Chosen option: "the card's three answers, a short window, her own question dropped".

* **Answers.** Yes allows once; "이번 대화 동안은 계속" / "for this conversation" answers `task`
  where the call has one, and once where it has none; no denies; later waits ten minutes. Nothing
  spoken answers `always` or `app`. A change is no longer an answer: a no that says more denies, and
  for her own call the line goes on to her as her next line; a yes that says more is asked again.
* **All of them.** "다 해" / "all of them" allows every waiting call once, only when none of them
  takes a number; otherwise she says she asks one at a time. A task's question that needs a reply
  is not part of it.
* **How many.** Each question says how many more wait after it.
* **The window.** A spoken answer counts only within `desk.eris.answer-window` seconds (10, from 5
  to 60) after her question ends, or after its caption shows while her voice is off. Later the
  question waits on the HUD and the line goes to her as a new one; `desk.eris.ask-now` asks again.
  A typed answer counts any time: only the person types.
* **Her own voice.** While she still says the question, no spoken line answers it. A spoken line
  mostly made of the question's words (two thirds of them, or of its characters in Chinese and
  Japanese) during the question or its window is her voice heard back and is dropped quietly. Until
  echo removal (JV-02a), her follow-up ear closes when she starts a question aloud.
* **Cut-in words.** "잠깐", "wait", "ちょっと待って", "等一下", "attends", "warte" are no answer.

### Consequences

* Good, because the voice and the card agree, and a spoken yes never outlives the conversation.
* Good, because her question from the speaker or a stray "yes" after the moment passed approves
  nothing.
* Bad, because an answer given after the window has to wait for her to ask again.
* Bad, because the echo test is by words: a person who repeats her question word for word as their
  answer is ignored too.

### Confirmation

`packages/runtime/src/eris/ask-answer.test.ts`, `asks.test.ts`, `ask-approvals.test.ts`,
`packages/runtime/src/settings-ui/declared.test.ts`. By hand on a Mac: a question asked aloud with
the speaker loud does not answer itself; "이번 대화 동안은 계속" on an agent's call in a turn.
