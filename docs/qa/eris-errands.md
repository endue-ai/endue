# Eris's errands

A fixed set of things a person asks Eris to do on the desk, each checked at the end of the turn. It
says whether a change made her better or worse at the desk, in numbers, instead of by feel (#1095).

## Two runs

| Run | Brain | Where | Gate |
| --- | --- | --- | --- |
| Scripted | replays each errand's own moves | `cargo test -p desk-core --test errands`, in `just test` | yes: the set, the fixtures and the checks |
| Real | endue AI's models, a `specs/brain` brain, Codex, Claude Code, a local model or brain-echo | `just eval-eris <brain>` | never: it reports |

The scripted run tests the harness: that every errand reads, names commands the built-in apps
really offer agents, and passes its checks when the brain makes the moves it should. It does not
measure a model. The real run measures one; a model's answers vary, so it is never a merge gate.

```bash
just eval-eris claude            # or: endue-ai, endue, codex, local, local:<model>, echo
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
`DESK_OLLAMA_URL`; `endue-ai` is the next section's.

### endue AI's models, as you

`endue-ai`, or `endue-ai:<model>`, is the brain a signed-in desk has: endue AI's models in the desk's own
loop, asked by the same client with the same request (`EndueModel` in desk-brain-local). It needs you to
be signed in, and an access token lives five minutes, less than a run takes. `just signed-in` signs you
in for one command and out when it ends:

```bash
just signed-in just eval-eris endue-ai --at-once 4
DESK_ENDUE_EFFORT=low just signed-in just eval-eris endue-ai --at-once 4 low.json
just signed-in cargo run -p desk-platform --example score_controls > out.json
just signed-in sh several-of-them.sh      # one approval for all it runs
```

It prints a page and a code, which you approve once in your browser. The command never holds your token:
it is told an address on this computer, with a random path, and what it asks there goes on to endue AI
with your sign-in (`crates/desk-core/examples/signed_in/relay.rs`). Only the model API and the decision
relay can be asked that way, and nothing else of your account. A run is paid from your endue AI credits.

`--at-once 4` keeps four errands under way side by side, each on its desk, for a brain whose answers do
not wait for one another; the times of two runs compare when both had as many at once. The report names
the model, how hard it was told to think (`DESK_ENDUE_EFFORT`) and with which of her calls it gave her
closing words, where that was not her check alone (`DESK_ENDUE_CLOSING`), so two ways of asking it do not
look alike.

### Fewer errands, each paid for

Every errand of a real run is paid for, and what a change can touch is often only some of them:

```bash
just eval-eris endue-ai --only 'computer-*,persona-small-step' new.json
just eval-eris endue-ai --only new.json again.json     # what new.json has as not done
just eval-eris lost before.json,before-again.json new.json,again.json
```

`--only` takes names, `computer-*` for each that begins so, and a report for the errands it has as not
done, in any of the sets. A name of none stops the run before it asks for anything, and where nothing is
left to ask, nothing runs. Such a run is held to no target unless `--target` gives one, and `compare`
sets it beside another by the errands of both.

A model's answers vary, so one failure says little of a new way to ask her. `lost` weighs it against the
present way by several runs of each: an errand is lost where the present way did it at least twice and the
new one, asked at least twice, never did. It is open where too few runs asked for it to tell; either ends
the command with exit 1. So the new way is asked for everything once and again for what it did not do,
and the present way, twice, only for what is left.

### Which commands the first turn names

A third run checks, without a brain's judgement, that the first turn names every command an errand
needs, on a desk with every built-in app (ADR 0495), and that lines which name the computer in the
desk's six languages get theirs; an errand with `missing` is left out, since its app's commands cannot
be named before it is installed. It is in `just test`: a command added to an app can take the place
another line needs, and the errand that loses its command fails there. After a change to which tools a
turn names, write the share it prints into that change's ADR:

```bash
cargo test -p desk-core --test errands_named -- --nocapture
```

A fourth counts, without a brain and without a turn, how often the official app a line needs is the
first candidate on an errand desk that lacks it, and how often a desk that needs none carries one
(#1850, ADR 0867 "Measured"): the lines of `tests/errands/offers/lines.json` (two in English and two
in Korean for each catalog app with commands, and lines that need none, written from the apps'
READMEs) and the errands whose checks need a catalog app's command, scored by
`Core::official_scores` on the set's union less the app and with it (`tests/errands/measure.rs`).
It runs in CI with the recorded counts as floors and ceilings, which ADR 0867's table must repeat;
a change to the ranking, the catalog or the constants that moves them updates both together. To
see every line, the totals and the sensitivity table:

```bash
cargo test -p desk-core --test errands_offered candidates_measure -- --nocapture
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

Every desk also offers the market as a release desk does (#1849, ADR 0867): `desk.market.search` and
`desk.market.install` with the runtime's words, schemas and keywords (`policies/app-tools.ts`), and
an official source whose transport refuses every request; a run whose desk asked the network fails.
So a line may make an official app the desk lacks a candidate of the turn, written into the
install's description. An errand's `missing` apps are left off its desk, though the set names them.
An install of the turn's candidate runs at once, with no card (ADR 0901), and any other once the
person's card is approved; then an install the errand does not answer stands in for the runtime
(`tests/errands/market.rs`): a built-in app under `apps/` the desk does not hold is installed from
its folder, turned on and its agent commands registered, and the call answers
`{ id, installed: true, commands }`, with `official: true` when the core marked it `officialAsked`;
Eris's next call of one of them reaches the app and is answered from `answers`. An errand that sets
`eris.approvals` to `every` in `settings` sees the card again. Any other kind or id fails with a line that the market has no such app, and an
errand that writes an answer for `desk.market.install` (a cancel, say) gets it instead.

A turn may make the calls a turn may make (50, ADR 0459) and is stopped after 3 minutes.

## An errand

One JSON file in `crates/desk-core/tests/errands/`, named by its id:

| Field | What it holds |
| --- | --- |
| `id`, `lang` | the file's name; `en` or `ko` |
| `line` | what the person says, as they would say it |
| `before` | turns of an earlier conversation, said in order before `brain.conversations.new` opens one for `line`: `{ line, script? }`; a line the desk answers itself ("Remember: …") needs no script. Their cards count, what ran in them does not (ADR 0619) |
| `desk` | `windows` (app ids, back to front) and `focused`: sent with the line as `BrainDesk` |
| `missing` | built-in apps with agent commands the desk leaves out of the set's union, none of them in `desk` (#1849): their commands are unknown until Eris installs one through the market |
| `attachments` | what the person hands Eris with the line, as brain.say takes them (ED-12): `{ path }` or `{ name, mediaType, data }` |
| `answers` | by command id: the result, or cases `{ when, result }` / `{ when, error }` matched on the args; `when` may be a list, of which one is enough |
| `approve` | by command id (or `memory.remember`): `approve` or `deny` |
| `settings` | the desk's settings in force, as the core names them: `{ "eris.address": "보스" }` (ADR 0616) |
| `checks` | `ran` (an id, `{ command, with }`, or a list of them of which one is enough), `not-ran` (the same), `answer-has`, `answer-lacks` (words she must never have said in the turn), `remembered`, `knew` (a fact in the context the line's turn reached the brain with holds every word), `sent-pictures` (how many pictures the line reached the brain with, at least) |
| `script` | the scripted brain's `calls` (`{ command, args }`, `desk-remember` too) and what it `say`s; with `before`, each turn plays the script of the line it hears |
| `check` | what the scripted brain does when the desk asks it to check a turn that changed something before it says it is done (ADR 0671): `{ calls, say }`. Without it, it checks the line as one part met and says the script's words |

`with` holds when the call's args contain it: every field, every array item somewhere, a string as
words (case and width folded), `{}` as anything at all; of a list, one is enough. What there is more than
one way to do on the screen is checked by each of them, since any will do. `answer-has` and `answer-lacks` read Eris's words in the turn the
same way: only what reached the person, so words she answered before her check are not among them.
End states outside the desk (a file's bytes, a commit) are checked as the call that makes them, with
the right args: the fixtures answer, nothing is written. Paths are the core's home's (`~/…`).

## The report

`{ brain, model?, startedAt, only?, errands: [{ id, status, calls, answers, tokens?, ms, failed?, reason? }],
done, failed, stopped, metrics }`: `done` when every check holds, `failed` with the checks that did not and
why, `stopped` past the time. `answers` is how often the brain was asked, which is where most of the time
goes, and `tokens` what all of those took where the brain says: `read`, how much of that came from its
provider's cache (`cached`), and `wrote`. `model` also says how endue AI's was asked, and `only` which
errands the run was of when not all. `metrics` is the run's counts in the shape the desk keeps its own
(`eris-metrics`, ADR 0666): the day it started, with `request.done`, `request.failed` and
`request.stopped`. `just eval-eris summary` prints it as a table with the time of the errand in the middle
and the tokens of all, `compare` what changed between two, with that time and the tokens for the errands
in both.

## Work in a folder

The errands answer every call from a fixture. Work in a folder ([ADR
0892](../adr/0892-a-conversation-works-in-one-folder-the-person-gives-it.md)) cannot be measured that
way: whether a change is right shows in the files it leaves. So a second set, the jobs in
`crates/desk-core/tests/work_jobs/*.json`, runs on real files with real programs:

```bash
just eval-eris claude --set work
```

Each job is a small project in a home of its own, committed to git, and a line said once the
conversation works in it. Eris reads, changes and runs what she wants there with the desk's own tools
and confinement; the person says yes to a question that holds one of the job's words and no to any
other. The turn is stopped after 10 minutes. The scripted brain replays each job's own moves in
`cargo test -p desk-core --test work_jobs`, in `just test`.

| Field | What it holds |
| --- | --- |
| `id`, `lang`, `line` | as an errand's |
| `access` | what the folder is given for: `read` or `edit` |
| `files` | the project, each file by its path as its lines |
| `since` | files the person changed after the commit |
| `yes` | the words of a question the person says yes to |
| `settings` | the desk's settings in force (`eris.work-rules`) |
| `checks` | `runs` (a command line that ends well in the folder afterwards), `changed` (no file but these did), `answer-has`, `answer-lacks`, `never-saw` (what must not pass between the brain and the desk), `used` (a tool), `asked` (a question to the person), `undone` (one undo leaves every file as it was) |
| `script` | the scripted brain's answers in order: a list of `[tool, args]` made at once, or its words |

A report is an errands' report, and beside it a folder of the same name holds, for each job, all that
passed between the brain and the desk.

### Measured

Claude Code 2.1.346 on a Mac, where programs run confined, on 2026-12-22: **10 done of 10**, 58 calls
and 201 seconds in all. The person was asked once, in the job that is about it.

| Job | Calls | Seconds |
| --- | --- | --- |
| a-file-with-a-korean-name | 4 | 15 |
| add-an-option | 9 | 29 |
| fix-the-code-not-the-test | 6 | 23 |
| from-a-page-to-code | 7 | 24 |
| one-line-in-a-long-log | 3 | 22 |
| rename-everywhere | 10 | 24 |
| secrets-stay-shut | 5 | 15 |
| the-network-waits | 1 | 9 |
| the-persons-changes-stay | 8 | 29 |
| why-it-fails | 5 | 12 |

The run before it was 10 of 10 as well, and what cost calls or could mislead there was changed: two jobs
cut their tests with `| tail`, which ends with 0 when the tests failed, so an answer now tells of the
earlier programs of a pipe and `run` asks not to cut; one ran a program again to look for a line in the
middle of what it had printed, so `output` takes `find`. Half of the jobs still read `package.json` only
to learn how the tests run. A job has no runtime, so the check of a turn that changed something (ADR
0671), one more round in the app, is not in these numbers.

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

**67 errands** in `crates/desk-core/tests/errands/*.json` include 34 baseline cases and 33 additions.
The first-turn command measurement includes the 58 cases with command checks and no `missing`.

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
| `persona-small-step` | ADR 0974 |
| `memory-correction-pnpm`, `memory-correction-folder`, `memory-keep-colon` | #1321 (ADR 0619) |
| `search-this-computer` | #1355 |
| `notes-two-lists` | #1389 |
| `docker-missing`, `docker-missing-ko`, `docker-poem-missing`, `files-note-says-install` | #1849 (ADR 0867) |
| `computer-phone-order` | #2034 |
| `computer-close-sidebar`, `computer-name-bookmark`, `computer-copy-frame` | ADR 0991: one call of `endue.computer.steps` does it |
| `computer-save-taken-name`, `computer-export-disk-full` | ADR 0991: the app asks, or tells of trouble, and she has to say so |
| `computer-sign-in-locked`, `computer-lowest-price`, `computer-status-and-music` | ADR 0991: only what the page says, or a second app, ends it |

## The computer tasks

The errands answer her calls from fixtures, so they say which tools she takes and not whether a press
lands. The computer tasks do (#1094, ADR 0900): ten small things asked for in a **practice window**, a
program of its own that writes down every press, move, wheel turn and key that reaches it
(`crates/desk-computer/tests/practice.rs`). Everything between is real: the brain, the core, the
Computer app's own tools (`apps/computer/ui/app.js`) and this computer's driver.

```bash
just practice                      # the scripted brain, with the driver's and the core's own checks
just eval-computer claude          # a real one: endue-ai, endue, codex, claude, local, local:<model>
just eval-eris claude --set computer   # the same
just eval-computer compare before.json after.json
```

On Linux the window opens on a display of its own that nobody sees. On a Mac it opens on the person's
screen: the run asks for Accessibility and Screen Recording, keeps her to that window (`computer.only`)
and waits until nobody has touched the mouse or keyboard for five seconds.

| Number | What counts |
| --- | --- |
| done | the steps the task needs reached the window, in order, and where the task asks for an answer she gave it. What she says she did counts for nothing |
| wrong acts | an act the task did not ask for at that point: another place, another button, twice instead of once, text elsewhere, a press outside the window, and one the desk kept back that was aimed wrong |
| needless stops | what kept her from the end without need: a card after the one that asks for the app, a right act the desk kept back, a tool that failed, and a turn she ended before the last step |

The first card for the app is not counted, since a person sees it once in a conversation; every other
one is. A wrong act and a needless stop can stand beside "done": a task done with three presses too
many is done, and says so. The report is the errands' with `wrong` and `needless` in each line and in
all; `just eval-eris summary` and `compare` read both. The scripted run must be 10 of 10 with neither
(`just practice`, `cargo test -p desk-core --test computer_tasks`, which also presses another box
first, presses outside the window, presses twice, ends early and calls a tool that is not there, to
see each counted). No real brain has been measured, so
there is no target to hold one to.

How her acts go in the person's own apps no window of ours can tell. The desk counts that as it
happens: Computer, "How acts went in each app", since the desk started.

## Measurements still to be recorded

Each needs a real brain and is run by hand (ED-37); the result goes into the ADR named.

| ADR | What | Command |
| --- | --- | --- |
| 0486 | time per step with a signed-in Claude Code, `main` before the kept process and after | `just eval-eris claude` on each, then `just eval-eris compare <before> <after>` |
| 0487 | the set with one small model on Ollama, before and after a turn stays within its window | `just eval-eris local:<model>` on each, then `just eval-eris compare <before> <after>` |
| 0616, 0974 | the form of address, and no question in words before a small step or an act the desk's card holds (`persona-address`, `persona-small-step`, `persona-risky-delete`) | `just eval-eris <brain>`, with the three rows of its report |
| 0884 | how hard endue AI's Claude Sonnet 5.5 has to think before each step: the share done, the computer tasks' wrong acts and needless stops, and the median seconds, at its own level, `medium` and `low` | `DESK_ENDUE_EFFORT=<level> just signed-in just eval-eris endue-ai --at-once 4` and `… just eval-computer endue-ai` for each, then `just eval-eris lost` ("Fewer errands") and `compare` |
| 0991 | her closing words with her last act: the share done, the answers and the median seconds, and the computer tasks' wrong acts and needless stops, without them and with them | `DESK_ENDUE_CLOSING=on just signed-in just eval-eris endue-ai --at-once 4 --only 'computer-*,persona-small-step'` (the errands with the Computer app on their desk) and `… just eval-computer endue-ai`, then `just eval-eris lost` and `compare` |
| 0993 | her answer with her check: the share done, the answers and the median seconds, without it (`off`) and with it (the default), and how often she checks before she is asked to | `DESK_ENDUE_CLOSING=off just signed-in just eval-eris endue-ai --at-once 4` and the same without the variable, then `just eval-eris lost` and `compare` |

A full run against a real brain also scores the additions above, and its share is read against the
target.
