---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris reads what the person hands her: attachments on brain.say, read by the core for one turn

## Context and Problem Statement

A file dropped on the bottom zone only put its name in the Drawer; a picture could not be pasted;
the Eris app quoted one saved text buffer into the line; a sweep's snapshot reached the brain as
words about a PNG it never saw (#1109, ED-12 of #1094). ADR 0466 gave turns image parts. How does
what the person hands Eris reach the brain, and what may she read because of it?

## Decision Drivers

* Dropping, pasting and picking are the person's acts (#721, ADR 0374): they grant, nothing else does
* One place decides what a file becomes for the brain, the same for every surface and every brain
* A turn stays within what a brain can take; memory never keeps what was attached
* Additive within v0: a line with nothing attached is the call it always was

## Considered Options

* The runtime reads each file and quotes it into the line, as the Eris app did
* The runtime sends paths only, and Eris reads them with her file commands
* brain.say carries attachments; the core reads them and grants a read for the turn

## Decision Outcome

Chosen option: "the core reads them", because only the core can tie a grant to the turn and it
already builds the turn's message and its pictures.

* **Contract.** `BrainSayParams.attachments`, at most 10: `{ path }` for a file the person dropped
  or picked, or `{ name, mediaType, data }` for bytes without a path (base64, at most 5 MiB).
* **Who.** Only the person's surfaces (the desk, the built-in Eris app) attach paths; any other
  caller gets `permission_denied`. Bytes grant nothing, so any caller that may converse sends them.
* **What the brain gets.** After the line: a text file as `[Attached file <path> (<size> bytes):]`
  and its start, at most 4,000 characters (12,000 for all of a line's), cut on a line, then how
  many bytes are left and the `endue.explorer.read` call that reads more; a PNG, JPEG or WebP as
  an image part after a line naming it, counted in the turn's picture budget (ADR 0466), or one
  line saying it was left out for a brain without pictures; anything else as its path, type, size
  and `desk.files.open`. A folder names `endue.explorer.list`.
* **The turn's read.** Each path grants `endue.explorer`, which answers Eris's file commands, a
  session read of exactly those files, taken back when the turn ends (`Core::ended`). A file it
  could already read grants nothing new.
* **Memory.** The session store and the episode keep the line and `(Attached: <names>)`.
* **Runtime.** Chips above the talk line, removable before Send; a drop on the bottom zone, a
  picture or file pasted into the talk line and Attach (the host's picker, else the palette) add
  them; a send that fails gives them back; a sweep's snapshot goes as a picture beside its words.

### Consequences

* Good, because every brain sees the same thing for the same file, and a text-only line is
  unchanged.
* Good, because the grant is the person's act, as narrow as the files, and lasts one turn.
* Bad, because a browser drop has no path: it goes as bytes, so Eris cannot read past its excerpt.
* Bad, because a document's page is not drawn yet: a PDF goes as its name, type and size.
* Bad, because the Eris app still quotes its own Attach into the line; it moves to attachments later.
