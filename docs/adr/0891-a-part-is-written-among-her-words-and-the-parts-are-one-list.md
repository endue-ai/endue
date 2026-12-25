---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# A part is written among her words and drawn as it comes, and the parts are one list

## Context and Problem Statement

Her answers had two roads (ADR 0875). Her words were laid out as they came, with no call, but only
into what words can say: a lead, steps, a checklist, rows, a table. A chart, a number, a slider
(ADR 0889) or options needed `desk.eris.card`: a tool call that arrives whole after its round
trip, with her words waiting on it. So the answers that most want a picture were the slowest to
show one. And what a part takes was written in four places by hand (the reader, the tool's
description, the drawing, the words for Eris), which nothing held together. How does a part
arrive with her words, as fast as they do, and how do the four stay one?

## Decision Drivers

* A picture shows while she still answers, with no call and no wait
* One way to write a part, in a card and among her words
* What is not yet whole never shows as code, nor comes and goes
* Her voice does not read a part; her words elsewhere do not show its code
* A part's description, reader, drawing and words cannot drift apart
* No change to `specs/`, no dependency

## Considered Options

* A fence named `part` among her words, holding the part as a card's blocks would; one list of parts
* A compact language of the desk's own for parts among her words
* Always the card: make the call faster

## Decision Outcome

Chosen option: "a fence named `part`", because a brain already knows how to write a fence and how
to write a card's part; nothing new is taught but the fence's name.

* **The fence.** A line of three backticks (or tildes) and `part`, then one part as JSON or a list
  of them, as in `desk.eris.card`'s blocks, then the closing fence (`eris-answer/inline.ts`). Her
  words before and after are laid out as before; the part stands where she wrote it. Any other
  fence is her words, a `part` inside it too.
* **As it comes.** A fence still open is read as far as it has come: the text is closed where it
  stands (a word half said is kept; a number half written, or a name with no value yet, is not),
  and, the most of it first, the first closing whose every part reads is drawn. So an entry shows
  once it is whole and a chart grows; with the parts that differ drawn alone (ADR 0890), nothing
  flickers. A fence not yet named is held back from her words. Forty-eight closings are tried.
* **What does not read** is left out, never shown as code. Parts among her words hold together by
  name as a card's do; one that does not is left out (`heldTogether`).
* **Not read aloud.** Her voice already skips fences (`speech-text.ts`). Where her words are read
  as prose and are hers (her turn's card, a conversation), the fence is drawn as its parts
  (`prose`'s `FenceDrawer`, `said-parts.ts`); her kept line leaves it out (`withoutParts`).
* **Her own words stay words.** Rows and tables laid out from her words are remembered by the part
  itself (`spoken.ts`): no formula is read in them, as before, while a part she composed in a
  fence beside them follows its sliders.
* **An answer that holds a part of hers** stays open as long as a template's card (30 s).
* **One list** (`eris-answer/parts.ts`): each part's fields as a brain is told them, and an example
  that reads. The tool's description is written from it; a part missing there does not compile;
  its test holds each example to the reader, the drawing, the words for Eris, the kept view and
  the change in place.

### Consequences

* Good, because a chart is on screen while she is still speaking, with no call.
* Good, because a brain learns one way to write a part, and the description cannot name a field
  the reader does not take.
* Bad, because JSON among her words costs more of her output than a language made for it would;
  a part is small, and the card remains for a large one.
* Bad, because a brain that writes the fence wrong shows nothing where a card would have been
  refused with a reason; there is nobody to tell among words.
* Bad, because the list holds the description and an example, not the reader and the drawing
  themselves: they are held together by its test, not by construction.

### Confirmation

`packages/runtime/src/eris-answer/inline.test.ts` holds the split and the closings;
`said.test.ts` the layout among her words, the growth at every cut, her voice, her answer place as
her words come and prose; `parts-list.test.ts` the one list; `vars.test.ts` and `controls.test.ts`
her own words staying words; `packages/runtime/e2e/eris-said-parts.spec.ts` a held turn in the desk.

## Pros and Cons of the Options

### A compact language of the desk's own

* Good, because it could take half the output of JSON.
* Bad, because it is a second grammar for the same parts, to teach every brain and to keep in
  step with the card's; a small local model writes JSON more surely than a language it never saw.

### Always the card, made faster

* Good, because there is one road.
* Bad, because a tool call cannot arrive before it is whole, and her words wait on it.

## More Information

The third of the three steps of ADR 0887. Amends ADR 0875 (the instant tier takes any part).
