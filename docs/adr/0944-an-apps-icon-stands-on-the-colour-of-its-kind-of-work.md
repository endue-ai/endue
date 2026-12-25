---
status: accepted
date: 2026-12-23
decision-makers: Team endue
---

# An app's icon stands on the colour of its kind of work

Amends [ADR 0265](0265-the-endue-look-follows-endue-ai-design.md) (the one colour belongs to the star).
Extends [ADR 0756](0756-one-icon-set-and-an-app-names-its-icon.md) (an
app names its icon).

## Context and Problem Statement

The desk ships about fifty apps with windows, and draws each as a 16px line icon in the colour of the text
beside it: in a window's title, a tab, the shortcut bar. In the launcher the icon stands on a plain tile, and
a notice or a permission question shows none. All of it is ink on paper, so a row of apps reads as a row of
alike marks, and a person has to read each name. The design kit adopted for the desk's apps gives each app a
coloured mark. Yet the endue look keeps colour for the star, status and data. How can a person tell an app
before they read its name, without colour that decorates, or that says what it does not mean?

## Decision Drivers

* An app is found by its colour and shape in the launcher, a title bar, a notice and a question alike
* Colour keeps meaning something: no state, choice or action is ever told by an app's colour
* The same app looks the same in every place, scheme and theme, and its icon can be read on its tile
* A person who does not want the colours, or needs contrast, has none
* Data only: no picture and no colour value that an app brings is drawn in the desk's chrome
* A manifest stays readable to a desk of 0.8.1, which refuses a field it does not know: fourteen official
  apps are updated through it ([ADR 0939](0939-fourteen-official-apps-leave-the-installer-with-0-8-1-as-the-stepping-stone.md))

## Considered Options

* Eight hues, one per kind of work, and each icon of the set has the hue of the work it tells
* The same eight hues, and the manifest names one beside its icon
* A colour of each app's own, as a value in its manifest
* A hue computed from the app's id
* A picture that each app brings
* Line icons alone, as before

## Decision Outcome

Chosen option: "eight hues, and each icon has the hue of the work it tells", because the colour then says
something true and learnable, the icon and the colour cannot contradict each other, and no manifest changes.

* **The hues.** `slate` code and the system, `blue` people and messages, `teal` devices, the network and the
  web, `green` time and plans, `amber` files and documents, `coral` pictures, sound and video, `pink` reading
  and learning, `indigo` agents and data. `packages/ui/src/icon-hues.ts` says which icon of the set has which.
  An icon that tells no kind of work, such as an arrow, has none and stands on a plain tile.
* **The manifest** names its `icon`, as ADR 0756 has it, and nothing more. Fourteen built-in apps name another
  one than before, so that no two share an icon.
* **The mark.** `appMark(appFace(app), size)` of `@endue-ai/ui` draws the icon in white on the hue's tile, in
  five sizes from 16 to 64 pixels (`packages/ui/src/marks.ts`, `marks.css`). An app without an icon has its
  letters on a plain one. A badge at the corner says how many, that something failed or that it waits for the
  person.
* **Where.** The launcher, a window's title and its tabs, the shortcut bar, the notification centre, the talk
  line's list, a permission question and the grants by app, and Settings' lists of apps and of the market. The
  canvas map keeps the bare icon, which the compositor strokes (ADR 0273).
* **What it never says.** The app's name stands beside every mark. The hues are none of the status colours and
  not the star's, and a mark is never a button's fill, a selection or a sign of what is unread or wrong.
* **Eris.** Her mark is her icon in her gold on a plain tile, and no other app's is. An agent, a tool server
  and the desk itself ask on a plain tile too: a colour is an app's.
* **The values** are tokens (`--desk-app-*`), the same in both schemes: white on each reaches 4.5:1 and each
  stands 3:1 from the desk's grounds. `desk.theme.app-colors` off, and high contrast whatever it says, put the
  plain values into the same tokens, so no page needs a rule for it. Forced colours keep an edge around the tile.

The principle of ADR 0265 now reads: colour belongs to the star, to data, and to an app's mark, where it says
which app and nothing else.

### Consequences

* Good, because a notice or a question shows whose it is before a word of it is read.
* Good, because one function draws every app's face, where the launcher, the title bar and Settings each had
  their own.
* Good, because a community app and an app that Eris made have a face as whole as a built-in one, those
  written before the colours too.
* Bad, because a full launcher is now the most colourful screen of the desk.
* Bad, because apps of one kind share a colour: the icon has to tell them apart, so no two built-in apps may
  name the same one.
* Bad, because an app cannot have the icon of one kind of work and the colour of another.
* Bad, because a theme app cannot change the hues; it would need a layer of its own.

### Confirmation

`packages/ui/src/marks.test.ts` holds the hues' contrast, the letters, and the guide to the sheet and to the
icons; `packages/runtime/src/shell/app-icons.test.ts` that every windowed built-in app names an icon of its own
and one that has a hue; `packages/runtime/src/theme.test.ts` that the setting and high contrast make them plain;
`packages/runtime/e2e/app-marks.spec.ts` that an app has one mark in Settings, in its window's title and in the
notification centre, in light and dark; `packages/runtime/e2e/forced-colors.spec.ts` that a mark and its badge
can still be seen.

## Pros and Cons of the Other Options

### The manifest names a hue beside its icon

* Good, because a maker can choose the two apart.
* Bad, because a desk of 0.8.1 refuses a manifest with a field it does not know, so the fourteen official apps
  could name none until the version an update starts from has moved, and a community app that names one could
  not be installed on a desk that is a little older.
* Bad, because it is one more thing to choose, and to choose wrongly: a table in the colour of messages.

### A colour of each app's own

* Good, because a maker keeps their own colour.
* Bad, because the desk would have to check every value against every theme, and fifty colours say nothing.
* Bad, because an app could take Eris's gold or the colour of a failure.

### A hue computed from the app's id

* Good, because no manifest has to change.
* Bad, because the colour is chance: Mail and Chat differ, and Mail and the terminal may be the same.

### A picture that each app brings

* Good, because makers know it from every other platform.
* Bad, because a stranger's picture would be drawn in the desk's chrome, beside a permission question, where it
  could pass for another app's.

### Line icons alone

* Good, because the desk stays ink and paper.
* Bad, because the person still reads a list of names to find an app.

## More Information

`docs/design/app-marks.md` has the hues, the sizes, how to choose and the markup. `docs/design-system.md` has the
amended principle.
