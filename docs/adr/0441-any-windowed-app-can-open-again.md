---
status: accepted
date: 2026-12-02
decision-makers: Team endue
---

# Any windowed app can open again

## Context and Problem Statement

A person asked Eris for ten Browser windows. The desk refused the second because the Browser
manifest omitted `instances: "many"`. Apps could already open independent pages as tabs.
The web view registry also stopped a single app from loading a page in its seventeenth window.

## Decision Drivers

* Give each requested window its own page, state and lifecycle.
* Keep ordinary app switching, file placement and permission checks predictable.

## Considered Options

* Declare `many` in each built-in app that needs another window.
* Let every windowed app use the desk's existing window instances on request.

## Decision Outcome

An explicit new-window request applies to every UI or native app whose surface opens in a window.
`desk.apps.open { app, another: true }` opens one. A positive integer `count` opens that many new
windows in one call and returns their IDs in `windows`. This lets Eris carry out a single request
without spending a tool call per window. A cold launch supplies the first requested window.

### Consequences

* Ordinary open still raises an app, and `per-file` still controls automatic file placement.
  Existing manifests, including ones declaring `one` or `many`, continue to load.
* The shell checks each window's page against its assigned surface and the app that owns the window.
* Each browser window can hold one web view. The shell ties it to the lifetime of its surface.
* A native program that draws one window runs once per window. Programs that already declared
  `many` or `per-file` keep their shared process (ADR 0154). All retain their app's bridge identity.
* Additional live windows consume renderer resources. The desk's existing sleep and wake rules apply.

## More Information

Amends the several-windows decision in ADR 0226 and uses the window keys from ADR 0212 and the
web views from ADR 0216. The corresponding Korean design section is
[창 꺼내기와 앱 형식](../ko/desk-structure.md).
