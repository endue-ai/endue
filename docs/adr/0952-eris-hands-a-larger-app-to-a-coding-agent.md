---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris hands a larger app to a coding agent

Amends [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (Eris makes apps
and sketches). Follows [ADR 0908](0908-eris-keeps-editing-an-app-she-made-in-versions.md) (ten kept
versions), [ADR 0909](0909-eris-checks-an-apps-page-after-she-makes-or-changes-it.md) (two tries to
fix), [ADR 0949](0949-an-app-eris-makes-reaches-what-the-person-allows-in-one-review.md) (one review
of what a made app reaches), [ADR 0580](0580-a-local-agents-run-outlives-the-desk-and-is-joined-again.md)
(a local agent's run outlives the desk), [ADR 0690](0690-a-confined-program-gets-only-what-it-needs-to-run.md)
(a confined program gets only what it needs) and [ADR 0405](0405-eris-answers-from-endue-ai-then-codex-then-claude-code.md)
(Codex before Claude Code).

## Context and Problem Statement

Eris writes an app's page herself, in one tool call (ADR 0807). That holds a tracker or a board, not
a mail client or a calendar: one reply cannot carry a few hundred kilobytes of script, and she cannot
run it to see what she wrote. The person may have Codex or Claude Code on this computer, which can
work on many files for many minutes. Handing them the job spends the person's own usage of that
program, runs a program that can do much more than write four files, and leaves its output where
the desk must decide what, if anything, becomes an app.

## Decision Drivers

* It starts only on the person's yes to what Eris asks it, every time, with the whole request shown
* What it writes installs only through the same save, check and review as an app Eris wrote
* The program reaches its one folder, its own sign-in and nothing of the desk's
* A failed, stopped or refused run installs nothing, says so plainly, and does not throw the work away
* One set of size limits for both ways of making an app

## Considered Options

* A build tool that runs the agent confined in a folder beside the apps folder
* Let the agent write into the apps folder and install what it leaves
* Run the agent through the Local agents app's `work`, in a folder the person picks

## Decision Outcome

Chosen option: "A build tool that runs the agent confined in a folder beside the apps folder",
because it reuses the made-app path end to end and keeps the program's output away from anything
that installs.

**The tool.** `desk.eris.app.build` takes `name`, `summary`, `prompt`, optionally `agent` (`codex` or
`claude`) and `app` (one of her apps, for a new version of it). It is irreversible with risk `runs`,
and the core asks the person every time it is called, whatever the approval level and whatever was
allowed before (`core_app_build/approval.rs`); a call with other text is a new question. The talk
line asks it as "hand {name} to {agent} to build in a folder of its own (it uses your {agent} usage,
may take a while, and may try again up to twice)", with the summary in the line and the whole prompt
a click away (`eris/ask-build.ts`). The preview the core keeps lists the prompt last, so a prompt cut
at 64 KiB still shows the rest.

**Which agent.** The first one installed and signed in (`program` and `home`, ADR 0884): the one she
names, else Codex, then Claude Code. If none is ready, nothing starts and her answer tells her to say
so and to offer a smaller version she makes herself.

**The folder.** The core's `app.build`, `app.build.read` and `app.build.drop` (`specs/bridge/v0`,
`app:manage`) keep one folder per app in `builds/` beside the local apps folder, never inside it: no
scan, watch, backup, index or install of apps reads `builds/`, also after a restart. A new version of
one of her apps gets that app as it is under `current/`. The agent writes four files there:
`make.json` (description, icon, size, commands, permissions), `index.html`, `style.css` and
`script.js`. The core reads them back without following links and skips, with a reason, anything
over 1 MiB or not UTF-8.

**The program.** It runs confined by the OS sandbox whatever the person's confinement setting: it
reads and writes its folder (allowed past the denial of the desk's own folders, and nothing beside
it), reaches only its own service on port 443, and keeps only what it needs to run and sign in (ADR
0690). Where nothing confines a program (Linux and Windows today), no build starts and Eris says so.
It starts with a clean environment: the person's `HOME`, user, shell, language and terminal, the
program's own config folder and API key if the person set them, and what the sandbox adds; none of
the desk's variables. Its temporary files go in its own folder, under `.tmp/`, which nothing reads
back: `TMPDIR` for most programs and `TMPPREFIX` for zsh, whose here-documents otherwise go to
`/tmp/zsh`. The sandbox lets it write nowhere else, and a real Codex run hit exactly that with the
person's temporary folder. Claude Code runs in print mode with `acceptEdits` (the sandbox,
not a prompt, keeps it in the folder), `--strict-mcp-config` and `--setting-sources project`, so
none of the person's MCP servers, hooks, extensions or allowed tools load. Its `--bare` would also skip
the person's instructions file, but it skips the sign-in too, so it is not used. Codex runs `exec`
with `mcp_servers={}`; it offers no switch for the person's global instructions that keeps its
sign-in. Where either program still reads those, the sandbox is what holds the run to its folder.
Claude Code's sign-in is in the keychain, which macOS guards item by item. Both programs signed in
and finished a small app inside the sandbox with the person's own sign-in, with no change to it.

Claude Code's commands stay closed: with `acceptEdits` it writes files but does not run a command
the person has not allowed, so it cannot run its own page's code. That is a choice, not a limit of
the sandbox, which would hold such a command to the folder as well. The desk opening the result
itself (the page check before install) says more about a page than the agent running its own code.
This is looked at again if real builds show that agents need it.

**Limits.** One build at a time, on this desk. One runs at most 30 minutes: the core stops it at its
deadline, also one it joined again after a restart, and it ends `timed-out`. The person can stop it
(the card's Stop, `desk.agents.stop`) and see its folder (Open folder) while it runs.

**The result.** When the run ends, the runtime reads the folder and checks it as it checks her own
app (`build-result.ts` and `model.ts`): make.json must be an object with only the keys above,
`index.html` and `script.js` must be there, and the page must pass `readMake`, `appOf` and the page
refusals. Eris's approved name wins over make.json's. What the brief says of the marks on
commands (readOnly and irreversible only for an app that reaches hosts or changes the calendar or
files) is the check's own sentence (`MARKS` in `made-permissions.ts`), and the command the brief shows
as an example goes through the same check in a test, so the two cannot say different things: a first
real build lost its first try to exactly that. A refused result goes back to the same agent
with the reasons, in the same folder, at most twice within the one yes; the start card says so. A
result that passes shows the person its size, what it asks to reach and how many commands it
answers, with Install, Discard and Open folder. Only the person's press installs it, through
`app.save` as her own app (ten kept versions, Undo, ADR 0949's review at first use), and the folder
goes. When its window opens, what its page reports (ADR 0909: an error, or a window that shows
nothing) is told to the person, with Undo. A build replaces the whole app: its make.json declares
everything it keeps.

**When it does not work out.** A failed, stopped, timed-out or refused build installs nothing and
says which, in plain words, with "Try again from here" (the same request, in the kept folder, with
two fresh tries) and Discard. Agents cannot press Install, Try again or Discard. An ended build's
folder stays seven days, as a removed app does, and the core removes it at the next start after that.
A build that ended while the desk was closed shows its card at the next start.

**Size.** Both ways now take a page of up to 400,000 characters of HTML, 200,000 of CSS and 600,000
of script (before: 200,000, 100,000 and 200,000); `app.save` still keeps an app under 2 MiB in all.
Calendar, the largest official app, has a 241 KB script and did not fit before; Mail (185 KB) and
Notes (93 KB) did.

### Consequences

* Good, because an app the size of an official one can be made on the person's own computer, and
  it lands exactly where Eris's own apps land, with the same versions, Undo and review.
* Good, because the program never meets the desk's keys, vault, other apps' data or installed apps.
* Good, because the person's paid work survives a failure for a week and can be picked up again.
* Bad, because only macOS builds; elsewhere Eris offers a smaller app of her own.
* Bad, because the person's global instructions may still reach the program where it offers no
  switch to leave them out.
* Neutral, because a built app's page is checked by reading it before install and by its own report
  once its window opens; opening it in a hidden page before install is a separate step.

### Confirmation

* `crates/desk-core/tests/app_build.rs`: a confined run in its own folder, read back, refused the
  home, the vault and the folder beside; the arguments and the clean environment, temporary files
  and a zsh here-document in its own folder; one at a time;
  the limit; going on in the kept folder; drop.
* `crates/desk-core/tests/app_build_folder.rs`: refusals, a seed that escapes, a complete app left
  in `builds/` that is no app after a restart, and the seven-day sweep;
  `crates/desk-core/tests/confine_unavailable.rs`: no build where nothing confines.
* `crates/desk-confine/tests/profile.rs`, `crates/desk-core/src/approval_action_tests.rs` and
  `core_app_build/*` unit tests.
* `packages/runtime/src/eris-make/build.test.ts`, `build-brief.test.ts`, `model.test.ts` and
  `packages/runtime/src/eris/ask-build.test.ts`.

## Pros and Cons of the Options

### A build tool that runs the agent confined in a folder beside the apps folder

* Good, because nothing it leaves can install by itself.
* Bad, because it is a second way into `app.save`, kept to the same checks by sharing their code.

### Let the agent write into the apps folder and install what it leaves

* Good, because it is the shortest path.
* Bad, because a half-written or unchecked app would be one scan away from the launcher.

### Run the agent through the Local agents app's `work`, in a folder the person picks

* Good, because it exists.
* Bad, because the person would pick a folder, the agent would run with the person's whole setup,
  and nothing would carry the result to the made-app path.
