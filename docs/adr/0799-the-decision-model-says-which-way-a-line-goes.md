---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# The decision model says which way a line goes

Amends [ADR 0730](0730-the-decision-model-shapes-the-turn-and-her-ear-hears-on-the-device-first.md)
(the decision model shapes the turn) and [ADR 0794](0794-a-turn-with-the-desks-tools-goes-straight-to-a-brain-that-runs-them.md)
(a turn with the desk's tools goes straight to a brain that runs them). Second phase of making
Eris decide as the person speaks, after [ADR 0798](0798-a-decision-reaches-the-desk-within-six-tenths-of-a-second.md).

## Context and Problem Statement

Her Eris on endue AI answers in words only, so since ADR 0794 every turn that offers the desk's
tools goes straight to the next brain, Codex or Claude Code on this computer. A desk with her
memory or any agent command offers tools on every turn, so every line went there, a greeting
included: each answer took one local agent run (5 to 13 s measured on 12-17) where endue AI's Eris
starts speaking within about a second. The decision model already reads every line the quick path
does not take (ADR 0730); it could also say whether the line needs anything of the desk at all,
and how much work it is.

## Decision Drivers

* A line of talk is answered by the brain that answers fastest
* No extra call: the same decision at the line's end says it
* A line that needs the desk's things never lands on a brain that cannot do them

## Considered Options

* Keep handing every tool turn on, whatever the line
* Two more questions in the one decision, `way` and `depth`, and a turn the model is sure needs
  words alone stays with the words brain, with no tool offered
* Ask the words brain first and hand on when it refuses (before ADR 0794)

## Decision Outcome

Chosen option: "two more questions in the one decision", because it costs no call and no time
the line was not already spending, and it turns the slowest path into the quickest for talk.

* `desk-intent`: every request asks `way` (`words`: a greeting, a chat, an opinion or a question
  answered from knowledge or what was said; `desk`: an app, a file, a window, a setting, the
  person's own things or memory, the web, a message or an agent) and `depth` (`light`, `normal`,
  `deep`), with `action` and, as before, `app` and `on`: five questions at most. `Hint` gains
  `words`, true when `action` is `chat` and `way` is `words` at `WORDS_SURE` (0.85) or more, and
  `depth`, kept at `DEPTH_SURE` (0.6) or more.
* `desk-core`: a line that follows no turn asks the quick path before the brain that runs it is
  chosen (`Conversation::start_placed`). `Tools::offers` takes the turn: a turn whose hint says
  words alone offers no tool (`Core::offer` returns none), so a words-only brain keeps it. A line
  that follows a turn is asked once its turn comes, where that turn ran, as before.
* The log line of a line that went to the brain carries `words` and `depth`, never the line, so
  the share of lines kept and their times can be read from the desk's log.
* `depth` is not acted on yet; the fourth phase uses it for the end check.

### Consequences

* Good, because a greeting or a question of knowledge is answered by endue AI's Eris at once.
* Good, because the decision model's answer, already paid for, now chooses the brain.
* Bad, because a line wrongly taken for words alone is answered without the desk's tools; she can
  only say what she knows. 0.85 is a first figure until the scoring run records `way`, and the
  person's next line ("check it") goes the desk's way.
* Neutral: until thresholds are scored (ADR 0798), the decision model is not asked and every line
  goes as before.

### Confirmation

`crates/desk-core/tests/eris_words_alone.rs`: a line the model is sure needs words alone is
answered by the words brain with no tool and the work brain is never asked; a line that needs the
desk's things, or one the model is unsure of, goes to the work brain. `crates/desk-intent` tests
check the questions and the hint.
