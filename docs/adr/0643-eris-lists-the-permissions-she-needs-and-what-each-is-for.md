---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris lists the permissions she needs and what each one is for

## Context and Problem Statement

Eris hears through the microphone, sees the screen, uses apps through Accessibility, follows hand
gestures on the camera and reads the calendar and contacts. Each of these rests on a permission the
system grants, and each feature fails on its own when one is off: the person learns it only when a
request does nothing. How does the person see, in one place, what Eris may use on this computer and
what each permission is for, and how does Eris answer "뭐 할 수 있어?" truthfully? (#1317)

## Decision Drivers

* One list, read from the sources the core already holds, never asking the system while reading
* The person changes a permission in the system's own settings, one click away
* Her answer names what works now and what one more permission would add, in the person's words
* A feature this computer has not is left out, not reported as missing
* Only the desk reads and opens them: agents learn nothing of the person's permissions

## Considered Options

* Two bridge methods the core answers, `system.access` and `system.accessOpen`, desk only
* The shell reads the permissions itself and draws them, with no bridge method
* Each feature's own Settings row says its permission, with no shared list

## Decision Outcome

Chosen option: two bridge methods in the core, because the core already holds every source
(desk-sys's microphone, speech recogniser, camera tracker, calendar and contacts, desk-computer's
Accessibility and Screen Recording), and the Settings window and her answer read the same list. The
shell holds none of these on Windows and Linux, and rows spread over Settings give her no one list
to speak from.

* **Spec** (`specs/bridge/v0/system.schema.json`): `system.access {}` answers `needs`, one
  `{ need, state }` per need in a fixed order: `microphone`, `speech`, `accessibility`,
  `screenRecording`, `camera`, `calendar`, `reminders`, `contacts`, `automation`,
  `notifications`. A state is `granted`, `denied`, `notAsked`, `restricted`, `unknown` or
  `unsupported`. `system.accessOpen { need }` answers `opened`. Both refuse any caller but `desk`.
* **Reading** never asks: a feature's first use asks, as before. Calendar write-only counts as
  `denied` (she cannot read it), contacts limited to the person's pick as `granted`. Reminders
  follows Calendar, which desk-sys asks for both. Automation (Apple Events) has no reader, and the
  shell owns notifications, so both answer `unknown`, with their page; automation is `unsupported`
  off macOS. A need without its source on this computer is `unsupported`, and Open does nothing.
* **Opening** goes through desk-sys `Pane::Privacy(Privacy)`: the Privacy & Security page of each
  need on macOS (`x-apple.systempreferences:`), the `ms-settings:privacy-*` page on Windows where
  one exists, and `unsupported` elsewhere.
* **Features.** The runtime (`eris/abilities.ts`) maps each feature to its needs: listening and
  talking (microphone, speech), seeing the screen (Accessibility, Screen Recording), using apps
  (Accessibility), gestures (camera), calendar, reminders, contacts, telling other apps what to do
  (automation), notifications. A feature works when none of its needs is `denied` or `restricted`;
  `notAsked` and `unknown` count as working, because the first use asks. It is left out when this
  computer has none of its needs.
* **Settings › Eris voice › What Eris needs** lists each need with the features that use it, its
  state and Open for one denied, restricted or unknown. One never asked has no Open: the system
  lists an app on its page only once the app has asked, and the feature's first use asks. The list
  reads again when the window comes back to the front.
* **"뭐 할 수 있어?"** (and its five other languages, as the whole line) is a talk-line route that
  runs `desk.eris.abilities` at once, with or without a brain: she says what works now and, per
  missing permission, what allowing it would add, naming the permission, aloud when her voice is on.
* The runtime's commands `desk.eris.access` and `desk.eris.access-open` are the only way the
  Settings window reaches the core for them.

### Consequences

* Good, because a request that did nothing has one place to look, and one click to the fix.
* Good, because her answer comes from the same list as Settings, so it never claims a feature the
  system blocks.
* Bad, because automation and notifications show `unknown` until a reader exists for them.
* Bad, because a permission changed in System Settings shows only once the window is focused again.
* Neutral: offering a missing permission on her own, and a spoken walk-through of the list, come
  with #1347.

## More Information

Issue #1317. By-hand checks on a Mac: `docs/qa/eris-needs-mac.md`.
