---
status: accepted
date: 2026-12-19
decision-makers: Team endue
---

# Permissions take one step: the desk's icon beside the system's list, and no ask of its own first

Builds on [ADR 0643](0643-eris-lists-the-permissions-she-needs-and-what-each-is-for.md) (the list
and its Open), [ADR 0644](0644-eris-offers-a-missing-permission-once-a-day-and-walks-through-setup.md)
(Open on a need never asked asks for it), [ADR 0813](0813-after-the-first-run-she-walks-through-the-permissions-by-herself.md)
(her walk) and [ADR 0815](0815-in-the-walk-she-rings-the-desks-row-in-the-system-settings.md) (her
ring on the desk's row).

## Context and Problem Statement

Allowing what the desk needs still takes the person through two hard steps. On the Accessibility
and Screen Recording pages of the system's settings the desk is often not listed at all (it never
asked, the list was reset, or a new build is a new app to the system), and the person has to find
`+`, then the desk in a file dialog. Her ring needs the desk's row and Accessibility to read the
page, so it cannot help there. And pressing her orb the first time showed endue's own prompt for the
microphone ("endue의 권한 요청 · 마이크 사용", with an English reason) before the system's own, a
question the person had just answered by pressing. Other Mac apps dock their icon under the system's
window to be dragged into the list. How do these become one step each?

## Decision Drivers

* The person grants every permission themselves, in the system's own settings or prompt
* One step on each page, in any macOS version, whether or not the desk is listed yet
* No question the person's own press already answered
* Apps and agents still ask for the microphone, as before

## Considered Options

* A native panel docked under the system's window, with the desk's icon to drag, for every page
  `system.accessOpen` opens; and the runtime holds its plain microphone from the start
* Her ring alone, made to find the `+` button when the desk is not listed
* A panel drawn by the desk's web runtime, in a floating window of its own
* Keep endue's prompt for the runtime's microphone, with its reason translated

## Decision Outcome

Chosen option: "a native panel, and the runtime holds its plain microphone", because only an AppKit
view can start a drag of the desk's bundle the list takes, the panel needs nothing read from the page
(no Accessibility, no Screen Recording), and the runtime already holds `perm:manage`, so endue's ask
before the system's protected nothing.

* **The core** hands each page `system.accessOpen` opens to the shell's `SettingsGuide`
  (`Core::set_settings_guide`): only a page that opened, never a need it asked for with the
  system's prompt, one this computer has not, or a page that did not open.
* **The shell** (`desktop/desk/shell/src/settings_guide.rs`) follows the page on a thread of its own:
  the system's window from the window list, whether it is in front, and `system.access` for the
  need. A non-activating panel at the floating level docks under the window (inside its bottom edge
  where the display has no room), hides while another app is in front, says the permission is on
  and leaves, and also leaves when the window closes for five seconds, after three minutes as her
  walk does, or when the person closes it. Each new page replaces the one before.
* **What it offers**: on Accessibility and Screen Recording, "Drag endue to the list above" and the
  desk's icon, whose drag carries the bundle's file URL; on Microphone, Speech Recognition, Camera,
  Calendar, Reminders and Contacts, which list an app once it asked, "Turn endue on in the list
  above"; Automation and Notifications, laid out otherwise, get none. Words are the shell's, in the
  desk's language. Outside an app bundle (a test binary) there is nothing to drag and no panel.
* **The runtime's microphone** (`crates/desk-boot/src/grants.rs`): the runtime holds plain
  `audio:capture` from the start. It captures only for the person's own act (a press or a long press
  of her orb, dictation, learning and checking their voice), and the chrome shows the microphone
  while it is on (ADR 0245). Her name (`wakeWord`, ADR 0503) is still asked for; apps and agents still ask.

### Consequences

* Good, because Accessibility and Screen Recording are one drag even when the desk is not listed,
  and her ring still marks the row where there is one
* Good, because her orb's first press meets only the system's prompt
* Bad, because the panel follows the window by polling (four looks a second) while a page is open
* Bad, because a page the system lays out otherwise in a future macOS may not take the drag; the
  words still say where to go
* Neutral: the runtime's microphone grant is listed and revocable as any; revoked, endue asks again

## More Information

By-hand checks on a Mac: `docs/qa/eris-needs-mac.md`.
