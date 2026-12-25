---
status: accepted
date: 2026-12-05
decision-makers: Team endue
---

# Eris coordinates workers across conversation turns

## Context and Problem Statement

A desk tool normally returns its answer to the conversation turn that called it. A local
investigation or a cloud conversation can occupy that turn for minutes. People need to keep
talking to Eris and see who is working on each part of their request.

## Decision Drivers

* Keep short exchanges responsive during long assignments.
* Preserve each worker's identity, permissions and result.
* Give Eris the results needed to coordinate dependent work.

## Considered Options

* Wait in the conversation for each agent's reply.
* Schedule work in the desk and give the conversation a receipt.

## Decision Outcome

The shell schedules a batch with `desk.eris.delegate`. It returns a receipt on admission,
runs up to four independent assignments concurrently and tracks each by its own ID. A task can
name earlier assignments it depends on. Their successful replies accompany its task as source
material. A failed prerequisite ends its dependent without starting a worker.

Every worker command runs as Eris. Local questions use the Local agents app's read-only command.
File changes use its reviewed work command. A cloud question goes through the reviewed
`desk.endue.ask` command, which verifies the signed-in person's active agent. The review
covers the question that will actually be sent, including any prerequisite replies.

### Consequences

Eris can accept another line after the receipt. A satellite appears when a worker command
passes admission and leaves when it answers. The desk delivers the result in a notification.
`desk.eris.helpers` opens the work list or returns recent results for Eris to summarize.
The scheduler lives for the running desk session; since ADR 0507 the core keeps its tasks and
history across restarts, and a restart marks unfinished tasks interrupted. The cloud conversation
remains available on endue AI when its reply requires further input.

## More Information

See ADR 0099 for local agent access, ADR 0110 for local runs and ADR 0409 for Eris's turn card.

