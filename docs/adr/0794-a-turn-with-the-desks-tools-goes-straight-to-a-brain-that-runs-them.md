---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# A turn with the desk's tools goes straight to a brain that runs them, on a lane of its own

Continues [ADR 0727](0727-a-turn-runs-beside-one-that-holds-the-session.md) (a turn runs beside one
that holds the session) and [ADR 0779](0779-her-work-runs-in-lines-and-a-line-that-follows-waits-in-its-session.md)
(lines that follow), and the brains Eris falls back on
([ADR 0094](0094-the-desk-chooses-erises-brain-and-falls-back-locally.md),
[ADR 0712](0712-erises-brains-are-connections-with-a-work-brain-and-a-way-back.md)).

Since [ADR 0884](0884-eris-runs-the-desks-tools-on-endue-ais-models.md) endue AI runs the desk's
tools in the desk's own loop, so its turns no longer go on to Codex; the lanes below stay.

## Context and Problem Statement

On a Mac signed in to endue AI, six of the person's requests sat at "thinking" for one to three
minutes while the first waited on a tool. The desk's log showed why. endue AI's Eris answers in words
only (FT-01): it runs none of the desk's tools, so it refuses every turn that offers them, and each
such turn fell to the next brain (Codex). The fall happened inside the turn, after the turn had taken
the endue conversation's session, and the next brain ran it directly on its own conversation's
session, never on a lane. So every request with a tool waited for the one before it on that one Codex
session; one tool that never answered held all the rest. Independent requests must never wait on each
other, and a spoken request must start at once. Where does a turn with the desk's tools go, and how
do two such turns run on the brain they go to?

## Decision Drivers

* Requests that do not depend on each other never wait for each other, whichever brain answers them
* No brain is asked a turn it is known to refuse: the refusal cost about two seconds a turn
* A turn handed to the next brain keeps lanes, follows (ADR 0779), stops by number and the fallback
  chain after it
* The log says where a turn went and how long each of its parts took, never the person's line

## Considered Options

* A brain known to answer in words only hands a turn with tools on before it begins; any turn handed
  on runs there as on the brain chosen, on a lane when that brain's session is held
* Keep asking the chosen brain first, and only run the fallback on a lane
* Let endue AI's Eris run the desk's tools

## Decision Outcome

Chosen option: "hand it on before it begins, and run it there on a lane", because it removes the
refused ask from every turn with tools and the queue behind the fallback's one session together.
Running the fallback on a lane alone would still pay the refusal on every turn; endue AI's Eris
running the desk's tools is a change of the closed service, for later.

* `BrainOptions::words_only`: the boot marks endue AI's Eris (`Brains::with_endue_words`); an HTTP
  brain at `DESK_BRAIN_URL` is not marked. `Conversation::runner`: when the chosen brain answers in
  words only and the turn offers the desk's tools (`Tools::offers`: her memory, or any command an
  agent may run), the turn goes to the first brain of its fallback chain that answers now, with the
  rest of the chain after it.
* The turn runs there through `run_placed` as on the brain chosen: on that brain's session when it is
  free, else on a lane (at most five), reading first what was said before it. A turn whose brain fails
  as out of reach mid-way is handed on the same way (`run_handed`), on a lane when the next brain's
  session is held. While another of the person's requests runs, the line carries the primer, so a
  lane on the next brain hears what was said.
* Codex runs side by side: each run names its answer and schema files by a run number and removes
  them when it ends (they were one pair of files for every run); pictures a turn hands over are named
  the same way.
* The log (`brain` channel): "a turn with the desk's tools goes to codex", and per turn how long each
  part took, past 20 ms: `ready` (from the turn to its first ask), each `answer` of the brain, the
  `tools` between them and the `check` (ADR 0671). An out-of-reach failure keeps its reason (`why`).

### Consequences

* Good, because six independent requests run side by side, each on a session of its own.
* Good, because a turn with tools starts about two seconds sooner: the refused ask is gone.
* Good, because a slow answer shows in the log where its time went.
* Bad, because each lane on Codex is a `codex exec` of its own: six at once cost six processes.
* Neutral: a turn without tools still goes to endue AI's Eris first; turns that follow a request
  (ADR 0779) still wait for it.

### Confirmation

`crates/desk-core/tests/eris_handed_lanes.rs`: two turns with tools while endue AI answers in words
only never ask it, run on two Codex sessions side by side (the second hearing the first's line), and
the log names where they went and their parts; a turn that falls to the next brain mid-way runs on a
lane there while another holds its session. `crates/desk-brain-local`: `codex_tests.rs` (runs name
their files apart), `pictures.rs`, `tests/claude_code.rs`.
