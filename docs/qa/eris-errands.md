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
| `checks` | `ran` (an id, or `{ command, with }`), `not-ran`, `answer-has`, `answer-lacks` (words she must never have said in the turn), `remembered`, `knew` (a fact in the context the line's turn reached the brain with holds every word), `sent-pictures` (how many pictures the line reached the brain with, at least) |
| `script` | the scripted brain's `calls` (`{ command, args }`, `desk-remember` too) and what it `say`s; with `before`, each turn plays the script of the line it hears |
| `check` | what the scripted brain does when the desk asks it to check a turn that changed something before it says it is done (ADR 0671): `{ calls, say }`. Without it, it checks the line as one part met and says the script's words |

`with` holds when the call's args contain it: every field, every array item somewhere, a string as
words (case and width folded). `answer-has` and `answer-lacks` read Eris's words in the turn the
same way: only what reached the person, so words she answered before her check are not among them.
End states outside the desk (a file's bytes, a commit) are checked as the call that makes them, with
the right args: the fixtures answer, nothing is written. Paths are the core's home's (`~/…`).

## The report

`{ brain, model?, startedAt, errands: [{ id, status, calls, ms, failed?, reason? }], done, failed,
stopped, metrics }`: `done` when every check holds, `failed` with the checks that did not and why, `stopped`
past the time. `metrics` is the run's counts in the shape the desk keeps its own (`eris-metrics`,
ADR 0666): the day it started, with `request.done`, `request.failed` and `request.stopped`. `just
eval-eris summary` prints it as a table, `compare` what changed between two.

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

## Target

The target is the share the first report reached: **28 of 34, 82%** (2026-12-09). A run meets it
when at least that share of the errands it scored is done. `just eval-eris <brain>` and
`just eval-eris summary <report>` end with the share and say whether it is met, and exit 1 when it
is not; `--target` holds a run to another (`--target 0.9`, `--target 90%` or `--target 43/48`):

```bash
just eval-eris summary target/eval-eris/local-<time>.json                # against 82%
just eval-eris local:<model> --target 90%
```

The target lives in `TARGET` in `scripts/eval-eris.mjs`; `scripts/eval-eris.test.mjs` checks that
this page names the same one. Raise both together, only from a report kept on this page.

## The set now

**53 errands** in `crates/desk-core/tests/errands/*.json` include 34 baseline cases and 19 additions.
The first-turn command measurement includes the 46 cases with command checks.

| Errand | Added by |
| --- | --- |
| `computer-new-tab-address`, `computer-next-song` | #1157 (ED-08) |
| `picture-what-is-in` | #1152 (ED-12) |
| `clipboard-copy-command`, `clipboard-summarise` | #1159 (ED-06) |
| `system-volume`, `system-appearance`, `system-lock` | #1162 (ED-04, ADR 0470) |
| `computer-side-by-side` | #1166 (ED-07) |
| `system-wifi`, `system-awake` | #1171 (ED-05, ADR 0471) |
| `calendar-move-three` | #1178 (ED-10) |
| `persona-address`, `persona-risky-delete` | #1299 (ADR 0616) |
| `memory-correction-pnpm`, `memory-correction-folder`, `memory-keep-colon` | #1321 (ADR 0619) |
| `search-this-computer` | #1355 |
| `notes-two-lists` | #1389 |

## Measurements still to be recorded

Each needs a real brain and is run by hand (ED-37); the result goes into the ADR named.

| ADR | What | Command |
| --- | --- | --- |
| 0486 | time per step with a signed-in Claude Code, `main` before the kept process and after | `just eval-eris claude` on each, then `just eval-eris compare <before> <after>` |
| 0487 | the set with one small model on Ollama, before and after a turn stays within its window | `just eval-eris local:<model>` on each, then `just eval-eris compare <before> <after>` |
| 0616 | the form of address and the pause before a risky act (`persona-address`, `persona-risky-delete`) | `just eval-eris <brain>`, with the two rows of its report |

A full run of the 48 against a real brain also scores the 14 above, and its share is read against
the target.
