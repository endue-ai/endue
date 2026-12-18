---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# A new desk offers three lines to try, over the talk line, for a week

Builds on [ADR 0729](0729-the-talk-line-stays-a-capsule-open.md) (the talk line is one capsule, what it
carries stands over it) and [ADR 0472](0472-a-short-line-runs-without-the-brain-through-one-catalogue.md)
(a short line takes the cheapest path first, before any brain).

## Context and Problem Statement

After the first run, the desk shows a capsule that says "Talk to Eris" and nothing about what to say.
People who have never had an assistant on their computer do not know which sentences work, and the
first ones they try ("summarise my week") need a brain, an account and time. The lines that work at
once, with no brain, on any computer (a screenshot, the volume, "what can you do?") are nowhere to
be seen. The launch plan asks for three lines to try in the first days.

## Decision Drivers

* The first sentence a person sends works at once, on any desk, signed in or not
* It teaches speaking: the row says "Try saying", the lines are what one would say
* It leaves on its own: a week, or once tried, or closed by the person
* It never covers what the talk line carries (her question, attachments, the agent chosen)

## Considered Options

* A row of three lines over the folded talk line for the first seven days, a press sends the line
* Lines in the first run only (the onboarding's last scene)
* A placeholder in the talk line that cycles through examples

## Decision Outcome

Chosen option: "a row over the folded talk line for seven days", because it stands where people
talk, the first days are when they look for what to say, and a press shows the line working.

* The row (`shell/talk-try.ts`) is mounted by the composer and set over the capsule by TalkChrome,
  under her question. It shows "Try saying" and three lines in the desk's language: "What can you
  do?" (answered by the desk, no brain), "Take a screenshot" and "Turn the volume down" (the spoken
  grammar's commands, run on the quick path before any brain in Korean and English).
* A press sends the line as if typed; that line leaves the row. The row goes for good once all three
  were sent, seven days after the desk first showed it, or when the person presses its close button.
  The desk's store keeps `talk.try` = `{ since, used, closed }`.
* It hides while the line is open, asks, carries something, or talks to an agent. It waits for the
  desk's start before it reads the store.

### Consequences

* Good, because the first line a person sends does something they can see or hear.
* Good, because the row teaches the words, which work spoken as well.
* Neutral, because a desk that existed before this change starts its week on the first start after it.
* Bad, because in Japanese, Chinese, French and German a typed command line waits for the decision
  model or a brain; spoken, the grammar takes it at once.
