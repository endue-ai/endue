---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Eris finds a command in any of the desk's languages: ranked words, no model

Since [ADR 0885](0885-several-acts-in-one-app-are-asked-once.md) two lone wide characters side by
side across a space pair, so "앱 꺼 줘" reads as "앱꺼" and "꺼줘".
Since [ADR 0975](0975-eris-reads-one-set-of-rules-and-only-what-holds-for-the-line.md) a turn names
only what the line calls for and the first commands of the app in front, and is no longer filled to 32.

## Context and Problem Statement

76 built-in apps register 752 commands, 473 of them for agents, and a turn names at most 32 tools
(`specs/brain/v0`). Until now a turn named the commands of the apps on the desk, the focused one
first, then the desk's own; Eris found any other command with `desk-tools`, whose query matched only
when every word was a substring of the command's English id, title, description or keywords. A
Korean line found nothing (#1114, ED-15 of #1094). How does a line in any of the desk's six
languages reach the command it needs, on the first turn when it can?

## Decision Drivers

* The same line on the same desk names the same tools: a turn is reproducible and testable
* No model is asked, and nothing leaves the computer, to choose the tools
* The apps already say what a command is called in six languages (their `messages`, ADR 0250)
* What worked before counts (ADR 0443)

## Considered Options

* Embeddings of every command, matched against the line by a model on this computer
* Ask the brain to pick the tools first, then run the turn with them
* Rank by words: stems and character pairs, against the titles in every language, with no model

## Decision Outcome

Chosen option: "rank by words", because it needs no model, no download and no second call, gives the
same answer every time, and the titles the apps translate already carry the words people say.

* `crates/desk-core/src/tool_rank.rs`: Latin words lose stop words and common endings (en, fr, de);
  Korean, Japanese and Chinese runs become pairs of characters, which needs no dictionary and
  copes with particles. A word met in the id, a title or a keyword earns 6, met by a shared
  beginning 3; in the description 2 and 1. The score is the sum over the line's words.
* Titles in every language come from each app's `messages/<lang>.json` under the command's
  `titleMessage` (`apps/words.rs`), read once and again when an app is installed, removed or
  refreshed.
* What worked: Eris's episodes on a like line (half its words shared), and the commands their steps
  ran that worked, add 6. The core keeps episodes, not the lesson store, so they stand for lessons.
* `cmd.tools` with a query answers the commands the line bears on, the best first, and `more`
  (spec change, additive) says how many matched past `limit`.
* A turn that cannot name every command orders them by score plus place: 4 for the focused app, 3
  for another app on the desk or the desk's own; a tie goes by place, then registration. A command
  neither on the desk nor borne on is left to `desk-tools`.
* A turn's tool and `cmd.tools` put the app's name in front of a description that does not say it
  (`Git: …`), since a command may now be named while its app is not in front; a test fails for an
  agent command whose description, so offered, does not name its app.

### Measurement

The errand set (`docs/qa/eris-errands.md`), played by the scripted brain on a desk with every
built-in app (42 with agent commands); an errand counts when every command its checks say ran is
named in the first turn (`cargo test -p desk-core --test errands_named -- --nocapture`).

| | Named in the first turn |
| --- | --- |
| Before (main at bf2fe43) | 25 of 31 (80 %) |
| After | 26 of 31 (83 %) |

Gained: `computer-quit-sketchpad`, `ports-who-3000`, `windows-tile`. Lost: `delegate-fix-tests`
and `windows-focus-notes`, Korean lines that need the desk's own commands, which the runtime
registers with English words only. Still missing: `windows-close-terminal` (the same reason), `computer-front-window` ("what's in the window
in front" ranks the desk's window commands above `endue.computer.look`) and `computer-type-memo`
("써 줘" is not "입력").

### The desk's own commands in six languages (#1328)

The runtime's desk commands registered their keywords in English and Korean only, typed at each
`define(...)`, so a line in any other language found them by luck. Their words now come from one
table, `packages/runtime/src/keywords/*.json`: every desk command offered to agents, with what a
person says for it in en, ko, ja, zh, fr and de. The registry adds the table's words after a
definition's own (each once, at most the 32 `cmd.register` allows), so no `define(...)` site copies
them; `keywords/index.test.ts` mounts the whole desk and fails when an agent-offered desk command
lacks a language, or when the table names a command the desk does not offer. The errands' desk
(`crates/desk-core/tests/errands/desk.rs`) reads the same files instead of carrying no words.

The same measurement on main at d8e3f43, which has 42 counted errands on 45 apps:

| | Named in the first turn |
| --- | --- |
| Desk commands with no words (as the errands' desk had them) | 30 of 42 (71 %) |
| Desk commands with the six-language table | 34 of 42 (80 %) |

Gained: `delegate-fix-tests`, `windows-focus-notes`, `windows-close-terminal` and
`clipboard-copy-command`. Still missing, none of them a desk command: `calendar-move-three`
(`desk.calendar.save`), `computer-front-window`, `computer-new-tab-address`, `computer-next-song`,
`computer-type-memo`, `system-lock`, `system-volume` and `system-wifi`.

### A line that names the computer

An app's name is a word of every command it has, so a line that says it names them all. The app
named Computer has 32 agent commands since #1918, and a turn has 26 places once the desk's own six
tools are in it. "On this computer" says where, and people say it of anything, yet it filled the turn:
"컴퓨터 꺼 줘", "Turn off my computer" and "Where's my passport scan? It's somewhere on this computer"
reached Eris without the command they need, and `search-this-computer` fell out of the errands. It was
worse where the word is written in wide characters: two pairs in Korean and five in Japanese, each
counted, outweighed any other word of the line.

* In a person's line the word for the computer earns the commands of that app alone 4, once: as much
  as the app in front earns and less than any word that names a command. The line's other words rank
  them (`tool_rank/computer.rs`). Another app's command that says the word keeps what it earns: "Keep
  the computer awake" is about the computer. In a query of `desk-tools` the word is the app's name, as
  before: who asks for "computer click" means the app.
* `desk.search` carries what a person says for a file ("where is my file", "find a file on this
  computer") in the six languages, and the computer's restart, shut-down, sleep and keep-awake carry
  spoken words (ADR 0825).
* The measurement is a test now, so the next command that falls out of a first turn fails it instead
  of waiting for someone to measure. It says of a line the desk runs itself, with no turn, that it
  needs none: `system-lock` and `system-volume` were never missing.

| On 47 apps | Before (main at 93de9a8c5) | After |
| --- | --- | --- |
| Errands that name every command they need, or need no turn | 46 of 47 | 47 of 47 |
| Lines in six languages that name the computer or ask for a file on it | 7 of 28 | 28 of 28 |

The lines were written for this change, so they measure it on known examples. What it costs: a line
with nothing else to go by ("Use my computer to do it") no longer names the Computer app's commands
first; Eris finds them with `desk-tools`.

### Consequences

* Good, because a Korean, Japanese or Chinese line finds its command through `desk-tools`, and a turn
  names the command a line bears on even when its app is not on the desk
* Good, because the order is the same for the same line and desk, and costs no model call
* Bad, because synonyms are not matched: "write" is not "type"; a word that is not in a title,
  keyword or description finds nothing
* Good, because the desk's own commands carry their words in all six languages from one table
  (#1328), which won back the two errands this decision first lost
* Bad, because the table is written by hand: a new agent-offered desk command needs its six
  languages there, which its test asks for

## More Information

Issue #1114 (ED-15), epic #1094. `specs/bridge/v0/cmd.schema.json` (`CmdToolsResult.more`),
`crates/desk-core/src/{tool_rank,core_tools}.rs`, `crates/desk-core/src/apps/words.rs`. Amends ADR
0088 (cmd.tools order) and ADR 0109 (which tools a turn names). The runtime's desk commands
register their keywords in the six languages from `packages/runtime/src/keywords/` (#1328).
