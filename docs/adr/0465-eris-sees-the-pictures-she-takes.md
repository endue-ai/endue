---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris sees the pictures she takes: image parts beside text, sent only to a brain that takes them

## Context and Problem Statement

`endue.computer.look` answers a screenshot as base64 in `image`, beside `mediaType`. Until now that
answer went to the brain as JSON text: a brain on this computer read it as words, and the
agent-program prompt cut every result to 16,000 bytes, so the picture was lost (#1096, ED-02 of
#1094). Eris could act on what an accessibility tree describes, never on a canvas, a drawing, a
remote screen or a photo. How does a picture reach the brain, and what happens with a brain that
cannot read one?

## Decision Drivers

* The same contract for every brain: endue AI, the local model, an agent program, brain-echo
* Additive within v0: a brain that ignores the new fields keeps working
* A picture never travels as text, and is never kept in memory episodes or the log
* A turn stays within what a brain can take, whatever the errand asks for

## Considered Options

* Keep pictures in the tool's JSON and let each brain find them
* A reference (a URL or a file) the brain fetches
* An image part beside text, inline as base64, in a message and in a tool result

## Decision Outcome

Chosen option: "an image part beside text", because the brain may be remote, the desk serves no
files to it, and every model API that reads pictures takes them as parts.

* **Contract.** `ImagePart { type: "image", mediaType, data }`: PNG, JPEG or WebP, base64, at most
  5 MiB decoded (6990508 characters). `UserMessage.content` holds `ContentPart`s (text or image);
  `ToolResultRequest` gets an optional `content` beside `output`. `Session.capabilities.images`
  says a brain reads pictures; absent means no.
* **Core.** An answer whose top level has a string `image` and a known `mediaType` is lifted: the
  bytes go in `content`, and `output.image` says `(sent as a picture)`. To a session that does not
  take pictures, `output.image` holds one line that a picture was left out, and Eris says she
  cannot see it; a picture of another type or past 5 MiB gets a line too. Only `look` answers in
  this shape now; other apps adopt it later.
* **Budget.** A turn sends at most 4 pictures and 8 MiB of them. A newer picture is always sent;
  past the budget the oldest give way, and the result that pushed them out says how many in a text
  part, so a brain that keeps the turn's history relies on the newest.
* **Adapters.** endue AI (`HttpBrain`) passes the parts and the capability as they are. The local
  model adapter asks Ollama's `/api/show` and takes pictures when the model lists `vision`; a
  picture goes in the message's `images` for the one request that answers it, and the conversation
  it keeps has "(picture)" instead (the state file never holds the bytes). Claude Code and Codex get
  the picture as `picture-N.<ext>` in the brain's folder, named in the prompt and removed when the
  run ends: Claude Code with only its `Read` tool for that run (`--tools Read`), Codex with
  `--image`. brain-echo takes pictures and says each one's media type and size.
* **Memory and log.** Episodes keep the line and the answer; the log keeps no result. Neither ever
  holds a picture's bytes.

### Measurement

`look` asks for at most 1280 × 800 PNG. The desk's own screens (48 frames of the README recordings,
scaled to fit 1280 × 800 and saved as PNG) are 81 to 166 KB, median 124 KB; full-screen photographs
at 1280 × 800 (the Astronomy portraits) are 0.2 to 1.6 MB. Four of the largest are 6.4 MB, within
8 MiB, so the count, not the bytes, bounds an ordinary turn; the bytes bound a turn of photographs.
Both numbers stay as the Assumptions of #1096 proposed.

### Consequences

* Good, because a brain that takes pictures sees what no accessibility tree describes, and the
  others say so instead of guessing.
* Good, because a text-only message is byte for byte what it was, and a brain that ignores
  `content` and `capabilities` keeps working.
* Good, because `ContentPart` reads as its text part (`part.text`), so code that reads a message's
  words did not change; a picture reads as no words.
* Bad, because pictures that gave way were already sent: a brain that keeps every result still
  holds them, and is only told to rely on the newest.
* Bad, because for a run with pictures Claude Code may read files in the brain's folder, which also
  holds the brain's state; it still reads nothing outside it and runs nothing.
