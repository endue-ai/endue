---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A made app leaves the desk as a bundle only after its trial

Builds on [ADR 0958](0958-the-desk-opens-an-apps-page-before-the-person-installs-it.md) (the trial of
an app's page, and its picture), [ADR 0807](0807-eris-makes-apps-and-sketches-with-the-desks-own-tools.md)
(apps app.save writes, inside `local.`), [ADR 0836](0836-code-apps-install-from-a-market-whose-signature-the-desk-checks.md) (a signed market, the
only way code reaches another desk) and [ADR 0843](0843-no-market-installs-one-of-the-desks-own-names.md)
(the names no market carries). The bundle is the market's `.desk-app` (`specs/market/v0` AppBundle).

## Context and Problem Statement

A person can make an app on the desk, with Eris or with a coding agent, and keep it there. To give it to
anyone else it has to leave the desk as a file a market can review: today nothing packs one, and a
person who copies the app's folder by hand takes whatever is in it. What leaves the desk, under which
id, and how does the desk make sure that what leaves is the page that was tried, and holds nothing of
the person's they did not mean to give away?

## Decision Drivers

* Another desk gets code only through a market, after its checks and its signature (ADR 0836): an
  exported file must not become a second way in.
* What is packed is what was tried: a trial that stood for other files proves nothing.
* A made app's id is `local.`, which every desk gives its own apps; a bundle needs an id of its own.
* A person's mail address, phone number, home folder or a key written into an app leave with it.
* The command line works everywhere; what a person on a release cannot use stays out of their way.

## Considered Options

* app.export in the core, after the trial of the same files, digest carried; the caller writes
* Zip the app's folder as it is
* Export from the runtime alone, the bundle built in TypeScript

## Decision Outcome

Chosen option: "app.export in the core, after the trial of the same files, digest carried; the caller
writes", because only the core reads the folder the app runs from, holds the trial it ran, and already
has the market's own bundle reader to hold the result to.

* **Only the app's own files.** app.export packs an app app.save wrote, and no other: its app.json and
  the files of its current version. Not the request that made it (it lives with the build, beside the
  apps folder), not its kept versions (`.versions`), not its stored data (the store is the desk's, not
  the folder's). The core reads them from disk itself; nothing a caller sends goes in.
* **A publishing id.** The person names `<publisher>.<name>`. The core puts it in the bundle's app.json
  and renames the app's commands to match (`<id>.<name>`); the app on the desk keeps its `local.` id. An
  id inside `local.`, `market.`, `desk.` or `endue.` is refused: the first two the desk gives, the last
  two it keeps for its own apps (ADR 0843). A file that names the app's `local.` id is refused, since it
  would name the wrong app once installed: a page names its commands by their name alone, as `desk.on`
  does.
* **The bytes tried are the bytes exported.** app.source answers a digest of the version's app.json and
  files as they are on disk (AppDigest). The runtime tries the page of those files and gives app.trial
  the digest as its `source`; the core keeps that trial, with its picture, as the trial of those files
  while it runs. app.export takes the digest as `tried` and refuses when the files on disk no longer
  have it, or when the core ran no trial of them. The runtime calls it only when the trial passed.
* **What looks private.** Before the bundle is answered the core reads every file as text. Anything
  shaped like a key (a private key block, the shapes of AWS, GitHub, Slack, Google, Stripe and API keys,
  a JSON web token, a secret written into the code) stops the export, named by its file, line and kind
  and never by its text. Mail addresses, phone numbers and the paths of a home folder are answered as a
  list for the person to look at before anything is written; they decide. A file that is not UTF-8 text
  is refused: a made app's files are the text app.save writes.
* **The market's reader holds it.** The core reads its own bundle with the reader another desk's
  install reads first (`marketplace::read_bundle`): a bundle that would not install is not answered. A
  bundle past 16 MiB is refused.
* **It writes nothing.** app.export answers the bundle's text, its sha256 and size, the private list and
  where the trial's picture is kept. The caller writes the file, after the person saw the list.
* **The person's command.** The runtime's `desk.apps.export` runs the source, the trial and the export;
  only the person's callers run it (the desk, the palette, the command line), never an agent or an
  app. `endue app export <app> <id> <file>` prints the private list and writes nothing without `--yes`,
  never writes over a file that is there, and says in one line what the file is for: a market's review
  or the developer's own folder, which `DESK_DEV_APPS` opens. No desk installs a `.desk-app` file
  directly, and this change adds no way to: installing an unsigned app stays the developer path it is.

### The picture

The picture is the trial's: the page in the shell's off-screen browser, with an empty store, every
permission refused, no network and the pretend desk (ADR 0958). It is never taken from a window of the
person's, so it holds none of what they keep in the app. The app e2e keeps an app whose page paints the
colour it stores: the person's window shows theirs, the export's picture the empty store's. The same
picture goes with a submission to a market in the next change.

### Consequences

* Good, because what leaves the desk is the page the trial passed, byte for byte, and the market can
  hold the submission to the same digest.
* Good, because a key written into an app does not leave the desk by accident, and the person sees the
  rest before they give it away.
* Good, because the bundle passes the reader every desk's install runs, so a market's first check
  agrees with the desk's.
* Bad, because the shapes are shapes: a key of an unknown kind passes, and a long literal named `token`
  stops an export that held no secret. The words say which line, so the person can see why.
* Bad, because the trial is kept only while the desk runs: an export after a restart tries the page
  again, which takes the trial's few seconds.
* Bad, because an app copied into the apps folder with an image in it does not export: its files are
  not all text.

### Confirmation

`crates/desk-core/tests/app_export.rs`: the bundle of a saved app is its own files under the publishing
id, its commands renamed, no app.json among its files, nothing of its kept version or stored data, the
sha256 of its bytes and the trial's picture, and another desk installs it from a signed market whose
key the test made; files changed after the trial, files never tried, a trial without a source and a
digest of other files are refused; the kept names, ids that are no app ids, an app app.save did not
write and a caller without app:manage are refused; a file that names the local id is refused and one
that names a longer id passes; mail, phone and home are listed with their file and line, and a key
stops it without being repeated; a file that is not text is refused. `core_app_export.rs` and
`private.rs` test the digest, the whole-id rule, the publishing id, each shape and what code must not
be taken for. `packages/runtime/src/eris-make/export.test.ts`: the trial with the digest, then the
export with it; nothing packed after a refused trial or where the desk cannot open a page; the person's
callers only. `crates/desk-cli/tests/app_export.rs`: the file written with what it is for, the private
list and `--yes`, no file written over, a refusal said. `e2e/specs/app-export.spec.ts`: the picture on
the CEF desk is the empty store's, not the person's window.

## Pros and Cons of the Options

### Zip the app's folder as it is

* Good, because it needs nothing new.
* Bad, because the folder is not a bundle: no market reads it, and no id other than `local.` goes in.
* Bad, because nothing ties it to a trial, and nothing looks for what is private.

### Export from the runtime alone

* Good, because the trial, the bundle and the file would be one module.
* Bad, because the runtime would pack what it read earlier, not what is on disk now, and could not hold
  the result to the market's own reader, which is Rust.
* Bad, because the key rule would be the runtime's, which another caller of the core does not pass.

## More Information

Submitting the bundle to a market, tested only against a local one, and the Settings › Apps items for
both, in development builds only, come next. A market's own server would re-run the same checks on what
it receives: the bundle reader, the id rules, the private shapes and, later, the trial (ADR 0958).
