---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# A turn's requests go on one connection

Amends [ADR 0806](0806-a-decision-call-outlives-the-desks-wait-and-keeps-its-connection.md) (how long the decision
model's connection is kept).

## Context and Problem Statement

A turn that operates the computer asks the model again after every act. Each of those requests opened a new connection
to endue AI: the desk stopped reading an answer at its last line, `[DONE]`, and dropped what was left of the body,
while its HTTP client gives a connection back only once a body was read to its end. A question to the decision model
opened one too after 15 s of quiet, which ADR 0806 left for later, and so mostly missed the 600 ms a line waits for it.

Measured from a Mac in Seoul on 2026-12-25, with no model at work, the middle of the requests:

| A request to | on a new connection | on a kept one |
| --- | --- | --- |
| the models' address | 521 ms | 223 ms |
| the decision model's address | 500 ms | 202 ms |

A connection served again after 15, 30, 60, 90, 120, 180 and 240 s of quiet, and no longer after 420. How does the desk
save the 0.3 s without ever asking on a connection whose other end is gone?

## Decision Drivers

* An answer is hers as soon as it is whole
* A person who cuts her off stops the model
* No request waits for a connection that is gone: a model's is given a minute for its answer to begin

## Considered Options

* Read the rest of an answer aside, and keep a quiet connection as long as nothing speaks against it
* Read the rest of an answer before it is given to her
* One connection held open for as long as the desk runs, with a request now and then to keep it so
* HTTP/2, one connection for everything

## Decision Outcome

Chosen option: "read the rest aside, and keep a quiet connection as long as nothing speaks against it". Reading the
rest first makes every answer wait for what the server does after it. A connection held open works while nobody asks
for anything, which this desk does not do. HTTP/2 needs another client under two crates, and saves what a kept
connection saves: a turn asks one thing at a time.

* **The rest of an answer** is read on a thread of its own, at most 64 KB and three at once (`Events::over`). An
  answer that is cut off is dropped with its connection as before, which is what stops the model.
* **Quiet.** The brain's connections are kept for 110 s: endue AI's end lasts four minutes, but some networks on the
  way forget a connection after two without telling either end. The decision model's are kept for 240 s
  (`fetch_kept`), for a question that finds nobody costs what one without an answer in time costs. Any other call of
  the desk goes on a connection that was quiet for 15 s at most, as before.
* **Not over sleep, not over another network.** The brain's connections are left when the clock went on by more than
  the desk ran, or when the computer's connections go out from another address, which a VPN changes too
  (`desk-brain-endue`, `here.rs`). Finding that address sends nothing.
* **Once more.** A request whose connection closed before any answer came is asked once more, on a new one. That is
  how a kept connection ends, and asking a model twice does nothing twice. An answer that began is never asked for
  again.
* **The model list** no longer holds up a turn: how much the model takes is read from the list the desk has, however
  old. It was asked for again in the middle of a turn once a minute.

### Consequences

* Good, because each answer of a turn after the first comes 0.3 s sooner, and so does the first when the last turn is
  less than two minutes past.
* Good, because a line typed within four minutes of the last one gets the decision model's answer in time as a rule.
* Bad, because a network that forgets a connection sooner than 110 s without a word makes the next request wait its
  minute out. It then goes to the next brain, or fails, and all kept connections are left.
* Bad, because a connection stays open at endue AI for up to four minutes after the last word.
* Neutral: a line after a longer quiet still opens a connection. Opening one when the person begins to speak or write
  is left for a decision of its own.

### Confirmation

`crates/desk-brain-endue/src/tls_tests.rs` (a server that counts: five answers on one connection, one cut off closing
its own, one closed or gone silent left with the others), `src/here.rs` (sleep, a clock set back, another network) and
`src/http/rest.rs` (bodies that never end). `crates/desk-brain-local/tests/openai_again.rs` (asked once more and no
more), `crates/desk-sys/tests/net_kept.rs` (a call takes no connection quieter than it allows) and
`crates/desk-platform/tests/decisions.rs` (questions one after another on one connection).
