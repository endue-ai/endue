---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris's character rides in the turn's context

## Context and Problem Statement

Eris answers through endue AI, Codex, Claude Code or a local model (ADR 0405), and only the local
ones get a prompt the desk writes, which says little more than "speak briefly and plainly". She
sounds like a different person in each brain, never addresses the person the way they like, and
goes ahead with a risky line as readily as a harmless one. How does every brain the desk asks get
one Eris, with the form of address and the length the person chose?

## Decision Drivers

* One persona text, in one place, for every brain
* The person sets how she addresses them and how much she says; kept on this computer
* No change to `specs/brain`; endue AI's own prompt is not the desk's to write

## Considered Options

* Facts of the turn's context (`TurnContext.facts`), with ids of their own
* A `TurnContext.character` field in `specs/brain`
* The persona in the local brains' system prompt only

## Decision Outcome

Chosen option: "Facts of the turn's context", because every brain already takes them, endue AI
included, and nothing in the contract changes.

* The core (`eris_persona.rs`) adds three facts to every turn of Eris: `desk.eris.persona` (calm,
  warm, a little dry wit; says what she thinks with a reason; never flatters; disagrees plainly
  and then does what the person decides unless it is unsafe; before a risky or irreversible act
  says once what could go wrong and asks whether to go ahead), `desk.eris.address` and
  `desk.eris.talk`. The persona text lives there and nowhere else.
* Settings, owned by the desk: `desk.eris.address` (a name or a title, one line of at most 40
  characters, quoted; empty means none) and `desk.eris.talk` (`brief` by default, `normal`,
  `chatty`; anything else counts as `brief`), in Settings › Eris voice under "Her manner".
* The local brains show facts whose id starts with `desk.eris.` under "How to speak, as the person
  set you up", before what the desk knows about the person, and their prompt asks for no length of
  its own any more: it defers to that setup.
* Errands may set the desk's settings (`settings`); `persona-address` and `persona-risky-delete`
  measure the form of address and the pause before a risky act on a real brain (`just eval-eris`).

### Consequences

* Good, because one text changes Eris everywhere, and the person's choices reach every brain.
* Good, because the pause before a risky act comes from her character, ahead of the approval
  card (ADR 0464) and the spoken answers of JV-17, which still hold whatever she says.
* Bad, because a brain reads the persona as background, not as its own system prompt: how firmly
  it keeps to it varies, and only the real errand run shows it.
* Bad, because about 120 tokens go with every turn.

## More Information

Issue #1279 (JV-09). Her voice picked by listening to samples is #1292 (JV-09b). endue AI's use of
these facts comes with the endue AI integration.

Since ADR 0881 a turn on a line the person said aloud carries one more fact, `desk.eris.spoken`: its
answer is heard, so the brain answers as speech.
