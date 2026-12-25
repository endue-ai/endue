---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# Every note is edited in the vendored component, and its preview shows only this computer's pictures

## Context and Problem Statement

Notes edited a note in the page's text area, and only one of 1 MiB or more in the vendored editor
component (ADR 0282). So nothing found a word in a note, a heading looked like the text under it, and
two editors had to behave alike. Its preview wrote a table as a line of pipes and a picture as its
alt text: `<desk-markdown>` draws what Eris, agents and other people wrote as well, where a picture's
address could tell a server that it was read. What does a note's editor stand on, and which pictures
may a preview load?

## Decision Drivers

* Find and replace, and Markdown that looks like what it is, for every note, in the person's language
* The text on disk stays the text typed: no format of ours between the person and the file
* An input method, a screen reader, sleep and undo no worse than in a text area
* Opening a note asks nothing of the network, and reads no file the person has not allowed
* One grammar: what the editor marks is what the preview draws

## Considered Options

* The component for every note, the text area under it for the page and for when it cannot load
* The text area for ordinary notes, with a find bar and a coloured copy of the text of our own
* An editor of blocks over a Markdown reader and writer
* For the look: CodeMirror's Markdown package, or the marks of `<desk-markdown>`'s own grammar
* For pictures: every address, the folder of the note, or one file at a time by its name

## Decision Outcome

Chosen option: "the component for every note", because a text area can neither mark what was found nor
draw a heading, and a block editor writes the file its own way. The text area keeps the whole text and
the selection, so saves, the preview and the page read one place, and it is the editor when the
component does not load.

* The look comes from `markdownMarks` in `@endue-ai/ui`, the grammar the preview draws. Its marks stay
  in the text, muted, at one size; no language package is added to the bundle.
* Finding is ours over the component's search: a match is whole characters ("하" is not in "한"), a
  whole word is one in Korean too, and matches are counted in slices of 8 ms, up to 10,000.
* `<desk-markdown>` loads a picture only when its page sets `images`, a function from an address to a
  URL. Without it, as everywhere but in Notes, a picture stays its words.
* Notes answers with `fs.url` for one exact file. A file its grants do not cover is asked for by name,
  up to 20 at once, when the person presses Allow; never its folder. An address on the web is never
  loaded.

### Consequences

* Good, because every note has find, replace, the look and undo that a preview or a save leaves alone.
* Good, because finding in a 4 MiB note holds the shell for at most 54 ms while words are typed
  (`packages/runtime/e2e/perf/heavy-open.spec.ts`).
* Bad, because a Notes window loads 280 KB more script, and shows its note about 35 ms later for it
  (125–140 ms after the page begins, against 83–102 ms, in the runtime e2e).
* Bad, because each key writes the whole text into the text area again: nothing to notice in an
  ordinary note, about 200 ms in one of 4 MiB, as before.
* Bad, because a picture on the web stays its words, in the person's own notes too.

## More Information

ADR 0282 (the component and how it is vendored), ADR 0070 (what a page keeps asleep),
`apps/notes/ui/{editor,editor-view,find-bar,pictures}.js`, `packages/ui/src/elements/markdown-marks.ts`.
