---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# Long work stays within its limits and its window, and nothing cut is lost

Changes [ADR 0459](0459-a-turn-that-may-call-no-more-tools-says-what-it-did.md) (how many calls a
turn makes) and [ADR 0487](0487-a-turn-stays-within-its-models-window.md) (what is sent past the
window) for the work of [ADR 0892](0892-a-conversation-works-in-one-folder-the-person-gives-it.md).

## Context and Problem Statement

A change in a project takes far more steps than an errand on the desk: reading, searching, editing,
running the tests and reading what they print. Fifty calls end it halfway. Its results outgrow a model
of any size before that, and then a turn failed: old results went as digests, but a model that states no
window, or states a larger one than it has, refused the request, and nothing asked again. An answer cut
to fit was gone, so its command ran once more for the rest. How does Eris work for an hour on one
request, end where the person wants her to, and still know what she was asked and did?

## Decision Drivers

* The person decides how much one request may cost, and reads how far it got
* A request goes on past the window by itself, on every brain
* The person's line, the desk's own words and the last steps are never lost to make room
* What was cut can be read, without doing again what made it

## Considered Options

* Limits of the work's own; notes written by the model when room runs out; cut answers kept whole
* No limit, and only the person's Stop
* End the turn at the window and let the person start a new conversation
* Leave it to each brain, as Claude Code compacts its own sessions

## Decision Outcome

Chosen option: "limits of the work's own, notes and kept answers", because the core sees every call of
every brain, and `desk-brain-local` writes every request of the desk's brains, endue AI's models
included (ADR 0884); both are one place.

* **Limits.** A request in a folder makes at most 200 calls and goes on for 60 minutes, which the
  person sets (`desk.eris.work-steps`, `-minutes`), and takes as many tokens as they set
  (`-tokens`, none unless they do). The time Eris waits for the person does not count. An ordinary
  turn keeps its 50 calls. From nine tenths of a limit on she reads once what is left, so that she
  brings the work to a state that holds; at the limit she is asked for her last words without tools
  (ADR 0459), which name the limit. "Go on" is a new request with all of them again.
* **Tokens** are what the brain says: `turn.completed` carries `usage` for each part of a turn, all
  that was read counted, also from a cache. A model that does not count has its bytes estimated
  (`about`); a brain that says nothing is held by the calls and the minutes.
* **Room.** `desk-brain-local` takes the window to be what the model states, 128,000 tokens when it
  states none, or less once it refused a request as too long. Past four fifths of it, after such a
  refusal, and past half once a turn is over, it makes room in the conversation it keeps: results older
  than the last quarter go as digests; when that is not enough the model writes notes on all that came
  before that quarter (what the person wants, what was decided, the files and how they stand, what is
  left), and the turn goes on from the notes, the person's line word for word and the last steps. A
  model that cannot write them gets the desk's own list of what was said and called. A refused request
  is asked again with less, three times at most, and never once words of its answer have reached the
  person.
* **Cut answers.** An answer past its share of the window (ADR 0487) is still cut on a line, and is now
  kept whole on this computer for the conversation: `desk_work_output` reads on in it, or finds the
  lines a pattern matches, as in what a program printed, and is offered from that answer on, with or
  without a folder. A command that pages by itself is read on with its own argument, as before. The
  last 40 are kept, in files only the person's account reads, until the conversation or the desk ends.
  An answer of the folder's own tools is made to fit the window from the start: a program's shows how
  it began and how it ended.

### Consequences

* Good, because work goes on past any window, also one the model only has when it refuses.
* Good, because a person who comes back reads what was done and what is left, not an error.
* Good, because a command that costs money, time or a question is not run again for the end of its answer.
* Bad, because notes lose detail. The files, the project's instructions, which come with every request,
  and the kept answers are what she reads again.
* Bad, because notes cost one more request of about the size of the window, and a new prefix for the
  provider's cache.
* Bad, because three bytes a token is coarse: a limit in tokens is as exact as what the brain counts.
* Neutral, because a brain behind `specs/brain` on a server keeps its own conversation and makes its
  own room.

### Confirmation

`crates/desk-brain-local/tests/long.rs` plays a turn of 90 results, more than three times what its window
of 16,384 tokens holds, and models that refuse, write no notes or are gone; `tests/tokens.rs` what each
server says of tokens. `crates/desk-core/tests/work_long.rs` plays the limits and `work_kept.rs` the kept
answers through turns with a scripted brain.

## Pros and Cons of the Options

### No limit

* Good, because nothing stops halfway.
* Bad, because a brain that goes round in circles costs money until somebody looks.

### End at the window

* Good, because nothing is summarized wrongly.
* Bad, because the person has to carry the work over by hand, and small models end after a few files.

### Each brain by itself

* Good, because a vendor knows its model best.
* Bad, because the desk asks Claude Code and Codex without their own tools and sessions (ADR 0109), and
  Ollama and the OpenAI-compatible servers do nothing of the kind.

## More Information

Amended by [ADR 1011](1011-a-conversation-has-a-window-of-its-own.md): once a turn is over the conversation is
held to a window of its own, and nobody waits for the notes.

Ideas come from Codex (notes that hand the work over, and the person's own lines kept), OpenCode (old
tool outputs go first, long outputs in a file) and Hermes (the limit learned from the refusal). The code
is the desk's own.
