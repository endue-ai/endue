---
status: accepted
date: 2026-12-09
decision-makers: Team endue
---

# A line for Eris takes the cheapest path first, and the desk holds the choices a decision model picks from

## Context and Problem Statement

Most requests to change the Mac are short: "turn it down", "dark mode", "put this on the left". The
desktop epic (#1094) gives Eris commands for them (#1098, #1099, #1101) and opens the spoken ladders
to a typed turn (#1102), but each is still a turn of the brain, which costs seconds and tokens.
Hands-free use reads a heard line with a grammar first (ADR 0442), only while Listening is on, and
the grammar matches only the phrases it lists. endue AI's platform has a decision model, which picks
one of the choices it is given and says how sure it is, in a fraction of a turn's time and cost, and
writes no text. Which path does a line take, who holds the choices, and what may a pick do?

## Decision Drivers

* The fewest model calls for a request, and none where a rule decides
* A wrong act is worse than a slow one: an unsure pick becomes a turn, not an act
* The desk holds no provider's key; closed services are reached through public contracts
* The choices grow with the desk's commands, without waiting for a platform release
* The person's words leave the computer only for where they already go
* No model decides what waits for approval (ADR 0432)

## Considered Options

* Every line to the brain, whose tools are the commands
* A larger grammar, and the brain for the rest
* Grammar, decision model, brain; the platform holds the choices
* Grammar, decision model, brain; the desk holds the choices and the platform relays

## Decision Outcome

Chosen option: "the desk holds the choices and the platform relays", because the commands live in
this repository and a new one should need no release of endue AI.

* **The path.** A line for Eris, typed or heard, goes down four steps and stops at the first that
  takes it. One: desk-spoken's grammar on this computer; a match runs. Two: rules send a line to the
  brain at once when it is over 500 characters, the desk is signed out or offline, the brain is not
  endue AI's (ADR 0405), or the account has not acknowledged the notice. Three: one call to the
  decision model with several questions at once: `action` (the commands the line may mean, and
  `chat`) and the values that can be listed, such as which running app and on or off. Four: the brain.
* **When a pick acts.** Only when the action is not `chat`, its confidence reaches the catalogue's
  threshold, every value the command needs was found, and the answer came in time. A number is read
  by code (desk-spoken's `numbers`), never by the model. Anything else is a turn with the same words.
* **What a pick cannot do.** It names a command; what that command waits for is the tier it already
  has (#1098, #1099, `desk_spoken::tier`). The model sees the person's line and the names of running
  apps under keys (`a1`, `a2`): never the screen, the clipboard or anything others wrote (ADR 0440).
* **Whose act.** A line the person typed is their own act, as a spoken one is (ADR 0444): a command
  picked for it runs as theirs. A turn of the brain stays an agent's.
* **The catalogue** (`crates/desk-intent`). Each row names an agent command and its arguments, one
  English sentence saying when to choose it, the values it needs, and example lines with the answer
  expected. A test fails for a row whose command no app offers. The examples are the scored set, per
  language. The threshold comes from the false acts measured on that set and is kept with the model
  version it was scored on. A language with no scored set skips step three, and an answer from
  another model version meets the stricter threshold kept beside it.
* **The relay** (`specs/platform/v0/decisions.openapi.yaml`). The desk sends the line and its
  questions. The platform holds the key and the model version, caps the size and each account's
  rate, sends nothing before the notice is acknowledged, and answers each question's choice, its
  confidence and the likeliest choices, with the model version. A decision that failed is an answer
  without one, not an error. The platform reads no meaning into the questions.
* **Scoring** is a command a signed-in person runs against the platform; its result is committed. CI
  judges how recorded answers are read, and no test leaves the machine.
* **Keeping a phrase.** A phrase a turn resolved to one command may be offered to the person to
  keep. Kept, it is a rule of the grammar and the same every time.

### Consequences

* Good, because a common request costs no model or one small decision, and the brain is for what
  needs words.
* Good, because a new command joins by rows of the catalogue in this repository.
* Good, because a misled pick can only name a listed command, and its tier still decides.
* Bad, because a line the decision model does not take waits for its answer before the turn starts.
* Bad, because the platform relays questions it did not write: its caps and its rate limit are the
  only guard of what the model costs it.
* Bad, because the platform changes the model version on its own schedule, and thresholds are
  stricter than they need be until the set is scored again.
* Bad, because the model is less sure outside English, so a language may stay without step three.
* Bad, because a pick is not the same every time: a line can act one day and become a turn the
  next. A kept phrase is the relief.
* Bad, because signed out, offline or on another brain, only the grammar is fast.

## More Information

Issue #1132 (ED-29), epic #1094. It builds on #1098 and #1099 (the commands a pick names) and #1102 (the ladders, typed),
and differs from #1114, which ranks the tools a turn names: here no turn starts. Follows ADR 0442,
ADR 0444 and ADR 0460. The relay's contract is proposed: endue AI does not serve it yet, and where
the account acknowledges the notice is the platform's to settle. To come: `crates/desk-intent` (the
catalogue, the questions, how answers are read, a fake), `decide` in `crates/desk-platform`, and the
core's one way in for typed and heard lines.
