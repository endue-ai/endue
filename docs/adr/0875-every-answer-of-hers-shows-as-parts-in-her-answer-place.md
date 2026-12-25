---
status: accepted
date: 2026-12-21
decision-makers: Team endue
---

# Every answer of hers shows as parts in her answer place

## Context and Problem Statement

Her answer card (ADR 0637) showed an answer easier seen than said: a title, prose, a table of
8×20 and a chart, inside her card beside her, for 30 seconds, one at a time. It came only when her
brain chose to call `desk.eris.card`, so most answers stayed words. A card that left could not be
seen again, and the person could not act in one: no box to tick, no step to go through, no option
to pick. A newer card replaced the last. What she showed, the person could not point at in the
next line ("this one", "the second option"), since she was not told what was on screen.

Every answer should be something to see, and seen fast: a quick answer should not wait on a
second model call, and a detailed one should be composed from parts that look like one family.
The person should be able to page back through her recent answers, keep one beside their work
without the desk growing heavier, act in it at any time, and Eris should know which answer they
are looking at.

## Decision Drivers

* Every answer shows as parts, with no extra call and no wait for a quick one
* One renderer and one family of parts for every tier, on the kit's tokens
* Her recent answers stay reachable, and the person can act in each at any time
* No new window process: an answer taken out is a card on the desk's page
* Eris hears what the person sees, the way she hears the windows (ADR 0124)

## Considered Options

* Her words laid out as parts as they come, templates for a quick card, parts composed for a
  detailed one, all in one answer place under her seat
* Have her brain always call `desk.eris.card`, and keep the card beside her
* A sketch window per answer (ADR 0807)

## Decision Outcome

Chosen option: "her words laid out as parts as they come, …", because it shows every answer at no
cost of time and keeps one look for every tier.

**Three tiers, one set of parts.** An answer is a list of parts (`eris-answer/blocks.ts`): a lead
sentence, text, a number, a row of numbers, label and value rows, a list, a checklist, steps,
options side by side, a table, a chart, a timeline of spans, a progress bar, choices, buttons
that send a next line, and tabs of a few parts. The instant tier needs no call: her words, as
they stream, are laid out by the desk (`auto.ts`): the first sentence leads, numbered lines become
steps, `[ ]` lines a checklist, `label: value` lines rows, a Markdown table a table, the rest
text. The quick tier is `desk.eris.card` with a `template` (summary, number, numbers, compare,
steps, checklist, timeline, table, chart, choices) and a small `data`, a few words to write. The
detailed tier is `desk.eris.card` with `blocks` composed in order, up to twelve. The tool's
description tells her to answer quick questions in words shaped that way and to call the card
for data, choices or anything longer, saying only a sentence or two beside it. The first card's
`text`, `table` and `chart` still work and become parts.

**One answer per turn.** The turn's hooks feed the hub (`hub.ts`): her words lay the answer out
every 80 ms as they come; a card in the same turn takes that answer's place, so a turn leaves one.
A turn that failed leaves none of its own words. Answers outside a turn (the subtitles' summary,
her words on the person's return) come as cards.

**Her answer place.** Answers drop from her seat at the top centre (`place.ts`), in a popover as
wide as an answer reads well, with a dot per answer under it, the arrows and ← → to page back
through her last eight. An answer folds to a small pill after its seconds (20 for words, 30 for
a template, 60 for parts), held while pointed at or focused, and stays open once the person acts
in it. While her task panel is open the place hides, folded; while the screen is shared it hides
too and comes back folded (ADR 0632). The place names the newest turn's answer, so her turn's
card leaves the words to it.

**Out to a window of its own, by dragging.** Dragging an answer by its top edge takes it out to a
card on the desk's page where it is dropped (`float.ts`), Enter on its grip likewise; let go near
where it started, it goes back. Three at most: a fourth sends the oldest back to the place. Each
answer is drawn once (`views.ts`) and its element moves between the place and its card, so a box
ticked or a step on stays where the person left it, and what they did is kept with the answer.

**Eris knows what the person sees.** `BrainDesk.answers` (specs/bridge/v0/brain.schema.json)
names the answers on screen, the one in her place first, then those out, each with its title,
where it stands among the eight, what it shows in short words and what the person did in it. The
core words it after the screen within a share of its own (768 characters past the budget of ADR
0124), each piece one plain line in quotes (`desk_context_answers.rs`), and says that "this" may
mean the first one. `desk.eris.answers.show` opens the place again on one of them.

### Consequences

* Good, because every answer shows at once and a quick one costs no call
* Good, because the three tiers look like one family and a theme reaches all of them
* Good, because the person can page back, keep up to three beside their work and act in each,
  and Eris hears it with the next line
* Bad, because the words she says and the parts drawn from them can disagree when her Markdown
  is loose; the parts fall back to text rather than guess
* Bad, because the desk's words for the brain grow by up to 768 characters while answers show
* Bad, because the answer place is drawn at the top centre with every edge setting, under the
  notices' card when the edges are `one` or `all`

## More Information

Amends ADR 0637: the card shows in her answer place, not beside her, and is kept from what is on
screen. `desk.eris.card.keep` keeps the answer in her place, else the last card of the last ten
minutes.
