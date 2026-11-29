---
status: accepted
date: 2026-11-29
decision-makers: Team endue
---

# Use app throughout the desk

## Context and Problem Statement

People find Notes through the launcher and open it in a window. Authors ship Notes and third-party tools in the same installable format. The product, SDK, protocol and repository need one name for that unit. Existing desks already have permissions, saved layouts and app installations tied to it.

## Decision Drivers

* A name that works in search results, a command line and an author guide
* The same manifest and privileges for built-in and community apps
* Continuity of app identity and separation of the shell and app origins

## Considered Options

* Change display strings and retain the previous authoring and wire vocabulary.
* Publish both sets of names through a compatibility period.
* Change the v0 interfaces together and convert existing desk records at the input boundary.

## Decision Outcome

Adopt the third option under [the v0 compatibility policy](0004-app-api-compatibility.md). The installable unit is an app. Built-ins live at `apps/<id>/app.json`, the desktop host at `desktop/desk/`. Authors use `@endue-ai/app-sdk`, `endue app` and the `desk:host/app` world for logic apps. The trusted runtime keeps `desk-app://app`. Each content surface gets its own origin on `desk-app-surface`.

### Consequences

* Search can identify a Desk app and an operating-system application independently.
* Existing IDs, choices, grants and app-owned records survive the upgrade. First launch converts desk-owned data before restoring a session. Changed configuration has a local backup. Archive import and offline export use the same mappings.
* Community authors recompile executable packages and publish a version for the current interfaces. Authors who store user data directly in browser storage provide export from the previous version and import into the new origin.
* A tracked-file terminology check covers first-party names. Upstream interfaces, third-party distributions, licenses and historical input data keep their required spelling.

## More Information

[Korean design, file tree](../ko/desk-structure.md#파일-트리) · [Migration epic](https://github.com/endue-ai/endue/issues/886) · [Architecture](../architecture.md) · [Author guide](../apps/authoring.md)
