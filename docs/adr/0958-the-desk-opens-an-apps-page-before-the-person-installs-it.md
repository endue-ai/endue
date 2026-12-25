---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# The desk opens an app's page before the person installs it

Builds on [ADR 0952](0952-eris-hands-a-larger-app-to-a-coding-agent.md) (a coding agent builds a larger
app in a folder of its own), [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md) (the page Eris makes and its `desk`
object), [ADR 0949](0949-an-app-eris-makes-reaches-what-the-person-allows-in-one-review.md) (what a page
reaches, asked first) and the page check of #1937 (`check-page.ts`). The trial runs where a page is
already kept from the network: the app frames' CSP of [ADR 0048](0048-app-frames-run-workers-and-webassembly-and-fetch-desk-files.md) and the top
page's sandbox (`web_host/top.rs`).

## Context and Problem Statement

A build that passes today's check only had its files read: they parse, they keep to the limits, the
manifest is well formed. Whether the page shows anything, throws on its first line, or answers the
commands its manifest declares is first known once the person has installed it and opened its window,
and then it is their problem. How does the desk know, before it offers Install, that the page works,
without showing the person a window and without letting a page nobody has reviewed reach anything?

## Decision Drivers

* The person sees what they would install before they install it
* A page in the trial reaches nothing: no bridge, no network, no file, no person's data
* What refuses a page goes back to the agent that wrote it, in words it can act on
* Export and submission can run the same trial later, with the same picture
* It can be done again on a market's server without the desk

## Considered Options

* Open the page in the shell's own off-screen browser, with a script that plays the desk
* Open it in a hidden window of the desk, with the real bridge
* Run it in a headless browser the desk starts as a separate program
* Keep reading files only

## Decision Outcome

Chosen option: "the shell's own off-screen browser". It is the engine and the CSP the page will run under
once installed, it needs no second program, and the page gets nothing of the desk.

* **`app.trial`** (`specs/bridge/v0/apps.schema.json`). It takes an app's files (the rule of `app.save`:
  at most 64, 2 MiB in all, each path once, inside the folder, none `app.json`), the entry page and a
  size, 160 to 2000 by 120 to 2000. It needs `app:manage` and a `local.` app. The core hands it to the
  shell (`PageTrials`, `core_app_trial.rs`). It answers the page's report, or that it did not load, and
  a PNG of the first screen. A desk without a shell answers `unsupported`.
* **Where the page runs.** The shell opens a windowless CEF browser with no bridge (the extra info says
  it is a web view, so the renderer gives it none), on a host of its own,
  `desk-trial-<n>.<app label>`, serving the files from memory through the app scheme. So the app
  frames' CSP and the top page's sandbox apply as they do to an installed page. It may load only its own
  host, `data:` and `blob:`. Popups, dialogs, file choosers and permissions are refused. One trial runs
  at a time, 10 seconds at most. The files and the browser go when it ends.
* **A pretend desk.** The runtime puts a script first in the page's head (`trial.ts`). It answers the
  SDK's start with the app's id, the person's language and theme, and no saved state. It keeps an empty
  store in memory, answers every permission request with a refusal, and refuses every other call. Make,
  edit and sketch keep opening a page in a window the person sees; only a build is tried.
* **When it reports.** The page check reports 2.5 seconds after `load`, not at load: since #2012 a page
  may add its handlers once its storage is read. Then the script reads the commands the page answers
  (`desk.answers()`, from `desk.on`). It logs one line, `desk.trial {problems, blank, answers}`, which
  the shell reads off the console. The shell then takes the page's next paint.
* **What refuses a page.** It showed nothing at all: no text, no control and nothing drawn. One colour
  alone is not enough, since a drawing board starts blank. Other reasons: an error or a rejection went
  uncaught; its security policy refused something; it did not load, or did not report in 10 seconds;
  or a command its manifest declares has no `desk.on` by then. A page whose `desk` is the SDK's own is
  not read for its commands.
* **A refusal is the person's too.** The pretend desk refuses every permission, so a page that does not
  handle a refusal is reported. A person may refuse too. The brief says so, and so does the last of the
  reasons that go back to the agent: handle a refusal on purpose and say on the page what the person
  can do, rather than swallow every error.
* **Back to the agent.** A refused page goes back to the same agent with the reasons, at most twice, as
  a failed file check does. Then the person hears why.
* **The picture.** It is the page at the size the app declares, in the person's theme. The Install
  notice shows it beside the status line and in the centre's row. The desk keeps it at
  `<data>/builds/.pictures/<app>.png` until the build is dropped, or seven days after no build names
  it. A saved session does not keep it.
* **Built for export and submit.** `tryPage` takes a saved app, not a build. So export and
  submission, the next task, can run the same trial and keep the same picture. If the market needs a
  picture of an app one day, it is this one.

This is a quality gate, not a safety boundary. The page writes its own report, and a page that wants to
pass can lie. What keeps the person safe is that the page reaches nothing in the trial, and that once
installed it reaches only what they allowed.

### What a market's server would need

To run the same trial without the desk:

* A headless Chromium runner with the same CSP and the same sandbox for the top page.
* The same pretend desk and check scripts (`trialScript`, `checkScript`), taken from the runtime.
* The same limits: files, size, one page at a time, the 10-second wait.
* Storage for the pictures, kept with the version they show.
* For apps on the SDK, which report no `desk.answers()`: the SDK reporting the names of the handlers it
  holds, so their commands can be compared too.

### Consequences

* Good, because the person sees the first screen on the Install notice before anything is installed.
* Good, because a page that throws, shows nothing, or forgets a command goes back to the agent before
  the person ever meets it.
* Good, because the trial runs under the CSP and engine of an installed page, so what passes behaves the
  same once installed.
* Bad, because a page that fails only after a click, or only with saved data, passes. The trial opens
  the first screen with an empty store.
* Bad, because the web desk has no shell to open pages in. There a build is offered as before, saying
  its page was not opened.
* Bad, because the refusals the trial's browser gives copy those of `web_host/web_refusals.rs`.
  `web_host` is under the motion gate ([ADR 0208](0208-the-compositor-is-judged-on-pixels-while-a-window-moves.md)), so they are kept apart for now.
  Merging them is a change that runs `just perf-motion`.

### Confirmation

`crates/desk-core/tests/app_trial.rs` (the limits, the caller, the picture kept and dropped);
`desktop/desk/shell/src/page_trial.rs` and `page_trial/client.rs` (the files served, the host kept, the
report read); `packages/runtime/src/eris-make/trial.test.ts` and `build-trial.test.ts` (the page as
tried, what refuses it, the fallback, the reasons back to the agent);
`packages/runtime/e2e/app-trial.spec.ts` (the pretend desk and the report in Chromium, a late command
included); `e2e/specs/app-trial.spec.ts` (app.trial on the CEF desk, with the picture on disk). By
hand: ask Eris to build an app, and see its picture on the Install notice.
