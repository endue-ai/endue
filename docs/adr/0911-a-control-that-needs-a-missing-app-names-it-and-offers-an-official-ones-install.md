---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# A control that needs a missing app names it and offers an official one's install

Builds on [ADR 0901](0901-an-official-app-the-person-asked-for-installs-at-once-with-undo.md) (an
official app the person asked for installs at once, with Undo) and
[ADR 0862](0862-an-official-app-that-passed-the-check-is-the-desks-own.md) (an official app that
passed the check is the desk's own).

## Context and Problem Statement

Many controls work through another app. The task row's Replay opens `endue.replay`. A profile turns
apps on. Ports stops a container through Docker Studio. Traffic stops a process through Ports. When
that app is missing, each place did something else:

* Replay was drawn anyway, and its failure was swallowed.
* A profile skipped the app without a word ("Builder morning" without Projects).
* Ports said the containers were "off or said no".
* Traffic dropped its Stop.

Official apps will leave the installer (ADR 0860), so a missing official app becomes common. How does
a control say what is missing, and help the person get it back, without the desk installing anything
on its own?

## Decision Drivers

* One way across the desk, the same words everywhere
* Only the person's press installs; a control finding an app missing never does
* An app from a market, or an agent, cannot install an official app through this way
* No bridge change, and no new permission for apps beyond calling the two commands

## Considered Options

* Two desk commands: one says what a missing app is, the other installs an official one on a press
* The control opens Settings › Market at the app's detail, and the person installs it there
* The desk posts a notice with Install whenever a control finds an app missing

## Decision Outcome

Chosen option: "Two desk commands", because only it gives one press where the control is.
Settings › Market takes a second press and leaves the place the person was in. A notice on every
miss is noise, and a notice is not where the person was looking.

* **What a missing app is.** `desk.apps.need { app }` (`official/needed.ts`) answers:
  * `installed`;
  * `official`: missing, and the build's catalog lists it;
  * `name`: the window's name for an installed app, the catalog's name in the desk's language for an
    official one, else the id.

  It reads only what the desk holds and the build's catalog, never the network.
* **Installing an official one.** `desk.apps.install-official { app }` installs an id the build's
  catalog lists, through the same path as an official app the person asked Eris for (ADR 0901):
  * the release's listing, with the permissions it declares;
  * then the notice with Undo.

  It refuses any other id, and points to Settings › Market. An app already installed is answered
  without doing anything.
* **Who may run them.** Both answer only three callers:
  * the person (no caller);
  * the desk's notices (`desk`);
  * the desk's own apps (`builtIn`: the installer's, and official apps that passed the release check,
    ADR 0862). These are first-party code that run the install only from a press handler.

  Market apps, agents and routines are refused before anything is read. Neither command is a tool of
  Eris's: she installs an official app only for the person's own words (ADR 0901).
* **The places.**
  * The task row shows Replay while `endue.replay` is installed. While it is missing and official,
    the row shows "Install Replay". Otherwise it shows nothing. Opening runs as a gesture, so a
    failure is said.
  * A profile switch posts one warning that names what the profile turns on and the desk lacks, with
    up to three Install actions for official ones. The quiet apply of a start says nothing.
  * Ports asks what a source's app is when its command is unknown. Its notes say
    "{names} are left out: {app} is not installed" with an Install button after Ask again. Once the
    install is done, it asks again at once.
  * Traffic shows Ports' install where Stop this process would stand, while Ports is missing and
    official.
* **Left as they were.**
  * Explorer's copy out of a container: the drag starts in Docker's own window, so Docker is there
    whenever such a drop happens.
  * Fleet's facets already name, in one line, the sources that are off.
  * The launcher already gives Git Studio's place to Git, and its "Get more apps" part already offers
    official apps that are missing (ADR 0866).

### Consequences

* Good, because every control that misses an official app now names it the same way and offers one
  press, and the press is the only thing that installs.
* Good, because the install goes through the release's signed list and leaves an Undo, as an install
  Eris made for the person's words does.
* Bad, because "official" is the build's catalog, read without the network. An app the catalog lists
  but this release's list no longer does is offered, and the install then says it is not on the list.
* Bad, because each app that adopts this asks the desk itself: there is no shared client in the app
  SDK yet.

### Confirmation

* `packages/runtime/src/official/needed.test.ts` covers the answers, the callers and the install's
  notice.
* `packages/runtime/src/shell/task-replay.test.ts` covers the replay control and the failure it now
  says.
* `packages/runtime/src/policies/profiles-missing.test.ts` covers the profile notice.
* `apps/ports/tests/sources-missing.test.ts` and `apps/traffic/tests/actions-missing.test.ts` cover
  Ports and Traffic, in English and Korean.
