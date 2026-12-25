---
status: accepted
date: 2026-12-25
decision-makers: Team endue
---

# An app that shows nothing is not the one in front

Amends [ADR 0615](0615-the-persons-line-carries-the-app-in-front.md) (which app "this" is said of) and
[ADR 0899](0899-an-agent-acts-with-a-persons-whole-hand.md) (when an app is brought to the front).

## Context and Problem Statement

"Press Save" goes to the app in front, and so does "this", a look and a verb that names no app. The desk took
macOS's word for which one that is, `frontmostApplication`. With Universal Control one mouse and one keyboard
work on a Mac and on the device beside it, and while the pointer is on that device macOS calls Universal Control
itself the frontmost app of the Mac. It is an agent with no window and no interface to read. A person who works
on the device beside and speaks to Eris here saw nothing pressed: "no app with an interface runs with pid …".

On the desk where this was found it had the front at every look for seven minutes. The screen showed an ordinary
app all the while, whose menu bar was the one at the top.

What is typed has a trouble of its own: keys go to the app that has them, and Universal Control hands them on to
the other device.

Which app is in front then?

## Decision Drivers

* "This" and "here" mean what the person sees on this computer
* Nothing Eris types ends up on another device
* One rule for all that ask which app is in front: a line done with no model, her brain's tools, the pages, hands-free
* With an ordinary app in front it costs nothing more to tell

## Considered Options

* The macOS driver passes over an app that shows nothing, and brings the one it takes instead forward before a key
* The core goes by the window list where the app in front has no interface
* Universal Control is passed over by its name

## Decision Outcome

Chosen option: "the macOS driver passes over an app that shows nothing". It is the one place all of them ask, and only
macOS has such apps in front. In the core each of them would need the rule, and its pages one more.

* **Which is passed over.** The app that has the keys, where it is no ordinary app (one with a Dock icon and a menu
  bar of its own) and has no window of 80×60 points or more on the screen (as ADR 0790 counts one). So is an app
  of the menu bar alone once its panel is closed: its icon up there is less than that.
* **Which comes in its place.** The app whose menu bar is shown, `menuBarOwningApplication`, if that is an ordinary
  one. The list of apps, the app in front and what has the focus (`apps`, `front_app`, `focused`) say the same, so to
  all above it is as if the one passed over were not there.
* **Keys.** Before a key goes out the app that was taken is brought forward, as one behind is (ADR 0899). Where macOS
  does not bring it, the act fails, says so and types nothing. A press on a control needs no keys: it leaves the
  front, and the pointer on the other device, as they are.
* **Never the lock screen**, whatever the window list tells of it. Where that list cannot be read, nothing is passed
  over.

### Consequences

* Good, because what is said of "this" window works while the person is at the device beside.
* Good, because the core, the pages and hands-free need no rule for it.
* Bad, because Eris's keys take the front from Universal Control, and what the person types next may come here until they
  move on. Her keys wait for their hands all the same (ADR 0784). This was not tried with two devices.
* Neutral, because a click and a scroll go to a place on the screen and are sent as before. What Universal Control does
  with them was not tried either.

### Confirmation

`crates/desk-computer/src/unseen.rs` has the rule and its tests. On a Mac, by hand and read only,
`cargo test -p desk-computer --test macos -- --ignored sees`: with the pointer on another device it fails without
this change.
