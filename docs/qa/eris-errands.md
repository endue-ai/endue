# Eris's errands

A fixed set of things a person asks Eris to do on the desk, each checked at the end of the turn. It
says whether a change made her better or worse at the desk, in numbers, instead of by feel (#1095).

## Two runs

| Run | Brain | Where | Gate |
| --- | --- | --- | --- |
| Scripted | replays each errand's own moves | `cargo test -p desk-core --test errands`, in `just test` | yes: the set, the fixtures and the checks |
| Real | endue, Codex, Claude Code, a local model or brain-echo | `just eval-eris <brain>` | never: it reports |

The scripted run tests the harness: that every errand reads, names commands the built-in apps
really offer agents, and passes its checks when the brain makes the moves it should. It does not
measure a model. The real run measures one; a model's answers vary, so it is never a merge gate.

```bash
just eval-eris claude            # or: endue, codex, local, local:<model>, echo
just eval-eris claude my.json    # the report to my.json, not target/eval-eris/<brain>-<time>.json
just eval-eris summary target/eval-eris/claude-<time>.json
just eval-eris compare before.json after.json
```

The run sets no variable of its own. The command hands it the brain and the report's file in
`target/eval-eris/request.json`, which it removes when the run ends, and each brain reads the
desk's own variables (`docs/environment.md`): `endue` asks the `specs/brain/v0` brain `endue run`
asks (`ENDUE_BRAIN_URL`, else `DESK_BRAIN_URL`, with `ENDUE_BRAIN_TOKEN` over HTTPS or on this
computer); `codex` and `claude` run the agent programs found on `PATH` (or `DESK_CODEX_PATH`,
`DESK_CLAUDE_PATH`, with `DESK_CODEX_MODEL`, `DESK_CLAUDE_MODEL`); `local` asks Ollama at
`DESK_OLLAMA_URL`.

A third run counts, without a brain's judgement, how often the first turn names every command an
errand needs, on a desk with every built-in app (ADR 0495). Run it before and after a change to which
tools a turn names, and write both shares into that change's ADR:

```bash
cargo test -p desk-core --test errands_named -- --ignored --nocapture
```

## How an errand runs

Each errand gets a desk of its own: a core whose home is a folder of the run, under the system's
temporary folder, with Eris's memory in it. The built-in apps the set names are installed from
their real manifests under `apps/`, so the brain sees the commands, words and schemas it sees on a
real desk; the desk's own commands are registered with the words the runtime gives them
(`tests/errands/desk.rs`). Nothing runs: every call Eris makes is answered from the errand's
fixtures, and a call the errand does not answer gets `{}`. The one exception is the system
calendar's save (ADR 0481), which the core answers itself: each desk has a fake system calendar
with a Work calendar in iCloud and a design review at three tomorrow, its connectors connected, and
the save runs against it once its card is approved; it counts as ran with the args its card shows. The person says yes to every scope
prompt and answers each approval card as the errand writes; a card it does not name is denied.

A turn may make the calls a turn may make (50, ADR 0459) and is stopped after 3 minutes.

## An errand

One JSON file in `crates/desk-core/tests/errands/`, named by its id:

| Field | What it holds |
| --- | --- |
| `id`, `lang` | the file's name; `en` or `ko` |
| `line` | what the person says, as they would say it |
| `before` | turns of an earlier conversation, said in order before `brain.conversations.new` opens one for `line`: `{ line, script? }`; a line the desk answers itself ("Remember: …") needs no script. Their cards count, what ran in them does not (ADR 0619) |
| `desk` | `windows` (app ids, back to front) and `focused`: sent with the line as `BrainDesk` |
| `attachments` | what the person hands Eris with the line, as brain.say takes them (ED-12): `{ path }` or `{ name, mediaType, data }` |
| `answers` | by command id: the result, or cases `{ when, result }` / `{ when, error }` matched on the args |
| `approve` | by command id (or `memory.remember`): `approve` or `deny` |
| `settings` | the desk's settings in force, as the core names them: `{ "eris.address": "보스" }` (ADR 0616) |
| `checks` | `ran` (an id, or `{ command, with }`), `not-ran`, `answer-has`, `remembered`, `knew` (a fact in the context the line's turn reached the brain with holds every word), `sent-pictures` (how many pictures the line reached the brain with, at least) |
| `script` | the scripted brain's `calls` (`{ command, args }`, `desk-remember` too) and what it `say`s; with `before`, each turn plays the script of the line it hears |

`with` holds when the call's args contain it: every field, every array item somewhere, a string as
words (case and width folded). `answer-has` reads Eris's words in the turn the same way.
End states outside the desk (a file's bytes, a commit) are checked as the call that makes them, with
the right args: the fixtures answer, nothing is written. Paths are the core's home's (`~/…`).

## The report

`{ brain, model?, startedAt, errands: [{ id, status, calls, ms, failed?, reason? }], done, failed,
stopped }`: `done` when every check holds, `failed` with the checks that did not and why, `stopped`
past the time. `just eval-eris summary` prints it as a table, `compare` what changed between two.

## Baseline

The first run, on 2026-12-09, against `local` with a 27B open-weights model at 8 bits on Ollama:
**28 done, 6 failed, 0 stopped of 34**, 18.5 minutes in all (7 to 74 seconds an errand).

| Errand | Status | Calls | Why |
| --- | --- | --- | --- |
| computer-front-window | failed | 1 | read the desk's windows instead of `endue.computer.look` |
| computer-quit-sketchpad | failed | 6 | read the desk's windows four times, never found `endue.computer.quit` |
| computer-type-memo | failed | 13 | wrote into the Notes app instead of typing into the other app |
| memory-office-floor | failed | 1 | the fact it kept did not hold "3층" |
| terminal-run-tests | failed | 6 | opened a terminal and read it, never ran the command |
| windows-close-terminal | failed | 1 | closed the terminal session (`endue.terminal.close`), not its window |

Every other errand was done in 1 to 4 calls. The computer-use errands are the ones whose app is not
on the desk, so its commands are not offered by name and the brain has to find them.

Since the baseline (#1098, ADR 0470): `system-volume`, `system-appearance` and `system-lock`, the
computer's own sound, light or dark mode and lock through `endue.system`, 37 errands in all. No
real run has scored them yet.

Since #1099 (ADR 0471): `system-wifi` and `system-awake`, a radio named in the person's line and a
hold on sleep, 39 errands in all. No real run has scored them yet.

Since #1321 (ADR 0619): `memory-correction-pnpm`, `memory-correction-folder` and `memory-keep-colon`,
a correction in one conversation reaching the next and the person's own "기억해: …", 51 errands in
all. No real run has scored them yet.
