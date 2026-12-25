---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris reads the clipboard when the line asks, and her copy can be undone

## Context and Problem Statement

`desk_sys::clipboard` read, wrote and watched text on macOS and Windows, but nothing put it on the
bridge, so "summarise what I copied" and "copy that command" were out of reach (#1094, ED-06,
#1100). The clipboard holds what the person copied in other apps: passwords, one-time codes, a
private message. How do agents reach it without reading what the person did not mean to hand them,
and without a card for every "what did I copy"?

## Decision Drivers

* A password manager's entry is never read out, to anyone
* Reading is what the person asked for when their line names the clipboard; otherwise they say yes
* Writing is a change that can be taken back (#716 tier 2): no card, an Undo
* One way in for agents, so the rule above cannot be walked around

## Considered Options

* Agents call `clipboard.read` and `clipboard.write` under their own grants
* Agents go through `desk.clipboard.read` and `desk.clipboard.write`; the bridge methods refuse them
* A new `risk` for commands that read the person's data

## Decision Outcome

Chosen option: "agents go through the desk's commands", because the card, the line rule and the
Undo then live in one place, and no grant an agent holds reaches the clipboard another way.

* **Bridge.** `clipboard.read` (`clipboard:read`) answers `kind`: `text`, `files` (absolute
  `paths`), `image` (a PNG of at most 5 MiB as `image` and `mediaType`, the shape ADR 0466 lifts
  into a picture; a larger one or a bare Windows bitmap without it), `empty` or `private`. Files come
  first (Finder also puts their names as text), then text, then a picture (a spreadsheet's cells
  also put one). `clipboard.write` (`clipboard:write`) answers `undo`; `clipboard.restore` puts the
  earlier text and its marks back, once, and refuses after another copy (`invalid_value`). An
  `agent:*` caller is refused all three.
* **Private.** An entry marked concealed or transient (nspasteboard.org's types, Windows'
  history formats) is `private` for every caller, the desk too; its contents are not read. The
  earlier text a write replaced is kept in the core's memory only, one write deep, and is answered
  by no call.
* **The card.** `desk.clipboard.read` is `irreversible` with no `risk`, so it waits at `every` and
  `important` (ADR 0464). The core lets it through, logged `allowed`, when the line of the turn it
  belongs to names the clipboard: a fixed list of words in the desk's six languages (clipboard,
  copied, paste; 클립보드, 복사한, 붙여; クリップボード, コピーした; 剪贴板, 复制的; presse-papier,
  copié; Zwischenablage, kopiert). The brain's words never count. A `risk` value was not added: it
  would change `specs/app` for one command.
* **The write.** `desk.clipboard.write` runs without a card. An agent's write shows a notice whose
  Undo runs `desk.clipboard.restore`, which only the person's gesture may call.
* **Data.** The answer is a tool result, which brains already read as data (ADR 0440), and the
  command adds `from: "clipboard"`.

### Consequences

* Good, because "summarise what I copied" is one call with no card, and a password is never sent.
* Good, because an Undo cannot overwrite something the person copied after the agent's write.
* Bad, because a line that names the clipboard in another sense ("don't touch my clipboard") also
  removes the card; the read still only reads.
* Bad, because the word list is fixed: a line in other words asks with a card.
* Linux stays `unsupported` until ED-28.

## More Information

`crates/desk-core/src/core_clipboard.rs`, `approval_level.rs`; `crates/desk-sys/src/clipboard*`;
`specs/bridge/v0/clipboard.schema.json`; `packages/runtime/src/policies/clipboard.ts`; the errands
`clipboard-summarise` and `clipboard-copy-command`.
