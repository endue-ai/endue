---
status: accepted
date: 2026-12-22
decision-makers: Team endue
---

# The desk, not the model, says what an act may cost, and some things stay the person's

Extends [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) (an agent's act waits
for the person) and holds every picture and read to the apps kept out by
[ADR 0852](0852-eris-remembers-the-text-on-screen.md).

## Context and Problem Statement

An agent's first act in an app asked, and "until this app closes" then let every later one through.
The card said "click left at (412, 300)", so the person could not tell a Pay button from Next, and
once they had said yes to Next, Pay needed no card. Nothing kept an agent from the system's password
dialog or from Privacy & Security. And the apps the person keeps out of what Eris reads were left out of
the front window's words and of the screen's history, but not of a screenshot or an accessibility tree.
How does the desk ask about what costs something, stay quiet about what does not, and keep what is only
the person's out of an agent's reach?

## Decision Drivers

* What costs money, deletes, sends, runs or records is asked each time, in words the person can check.
* What costs nothing asks no more than it did.
* The model takes no question away: a page it reads can talk it into anything.
* The same rule in all six languages, for an agent's act and for a spoken press.

## Considered Options

* A table of words read off the control, with the app's kind for keys (chosen).
* Ask the model to rate each act.
* Ask for every act.

## Decision Outcome

Chosen: the table, because the desk can apply it to what is really under the pointer, and the same act gets
the same answer every time.

* **What it costs.** `desk_spoken::Risk` reads the name of the control an act reaches (`pay`, `delete`,
  `run`, `send`, `record`, `move`, `agree`, the dearest first; `risk/words.txt`, eight languages). A word
  of a script with spaces has to be a whole word, one of Hangul, kana or Han may be anywhere; phrases that
  only look costly ("order history", "실행 취소") are taken out first. A key costs what its app makes of
  it: Return runs a line in a terminal and in an editor's terminal, and sends in a messenger; Delete with a
  modifier deletes in a file manager. A spoken press reads the same table for its tier.
* **What the name does not say.** "OK" and "확인" cost what the question over them asks for. The part of the
  window read for it is the largest round the button with no more buttons than a question has (six), never a
  page; one button alone is a notice and asks nothing. Return costs what the button it presses does: the one
  the window has ready (`AXDefaultButton`), else the one beside a field of a page or a dialog, and a line break
  in a field named a message or a comment sends it. A button with no name goes by its tooltip. In a call of
  several chords, one that the ones before it led to a costly button (Tab, then Return) is not sent.
* **What no word says.** An agent may say what an act costs (`costs`), as for a button with only an icon. It adds
  a card and never takes one away: what the desk reads itself counts whenever it is dearer.
* **What it changes.** A costly act has a card of its own at every call (`each`), which says what it costs
  (`perm.approval`'s `risk`) and offers no answer for the app or the conversation. Closing a window and quitting
  an app are asked at every call too, by the tool, the chord or the menu's item. Anything else goes on under the
  app's allowance. `eris.approvals: never` still asks nothing: that is the person's own choice.
* **What the card says.** The control's name as the screen has it, its app, and the whole text to be
  typed, in the desk's language: `카카오톡에서 “보내기” 버튼 클릭`; for an app's own verb (`computer.do`), the
  verb in that language. A password field's text is never shown.
* **What stays the person's.** The system's password and permission dialogs, password managers and the
  keychain, and the settings panes that guard the computer (privacy, users, passwords, updates, firewall,
  profiles, sharing, login items, transfer or reset) are `permission_denied` to an agent, before anyone is asked.
  An agent may still open the pane and say what to press. While the open pane cannot be read, nothing is sent
  there. An app's own verb waits for a dialog of the system to go too: its keys would land there.
* **What is not shown.** A window of an app the person keeps out is painted over in every picture, listed
  without its title, and refused as a picture, a tree or text; the list of windows is read before and after
  the picture, so one that opened in between is covered. A look tells how much a field holds, never what.

### Consequences

* Good, because "until this app closes" no longer covers Pay, Delete or Send, and the card names the button.
* Good, because no text on a page and no model can talk an act out of its card.
* Bad, because a button with only an icon, no accessibility name and no tooltip costs what the agent says it
  does. One it says nothing of goes on under the app's allowance, as every button did before.
* Bad, because a harmless control named by a costly word asks once more than it needs to. The `harmless`
  phrases are how to correct one.
* Bad, because a page can word its question so that nothing costly is in it. Its words can only add a card:
  what the button itself says is never taken back by them.
* Bad, because the ids and pane names that are closed are fixed in the core; a new macOS pane has to be
  added.
* Neutral: a password manager can no longer be filled by an agent at all; the person does that part.

### Confirmation

`crates/desk-spoken/tests/risk.rs` (names in every language), `crates/desk-core/src/computer/risk.rs` (keys by
app), `computer/around_tests.rs` (questions, notices, forms and pages) and `tests/computer/asked.rs` (their
cards), `crates/desk-core/tests/computer/named.rs`, `app_approvals.rs` and `verb_rules.rs` (what the card says and
offers, an icon, a quit), `kept_out.rs` (dialogs, panes, painted windows), `apps/computer/tests/looking.test.ts` (no
field's text). The closed macOS dialogs and panes, and the button Return presses there, have been checked by their
ids and names only, not on a Mac.

## Pros and Cons of the Options

### Ask the model to rate each act

* Good, because it could read an icon. That part is kept: it may add a question (`costs`).
* Bad, because the text it reads can tell it that a payment is harmless, and the same press gets a different
  answer from one turn to the next.

### Ask for every act

* Good, because nothing is missed.
* Bad, because a task of twenty presses is twenty cards, which people stop reading.

## More Information

#1094. The idea of a table and its kinds comes from opensky (MIT, `app/controls/cost.js`); the words are our
own.
