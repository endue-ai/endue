---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris does small things without asking, and asks once about what matters

Amends [ADR 0464](0464-eris-asks-only-before-what-matters.md) (acts on the computer and on web pages always
waited), [ADR 0123](0123-eris-uses-the-computer-under-computer-grants-and-approvals.md) and
[ADR 0272](0272-a-web-views-page-is-read-and-operated-under-a-grant-of-its-own.md) (a card for each app and
site), [ADR 0830](0830-she-works-behind-the-persons-window-without-taking-their-hands.md) (a card to borrow the
person's hands), [ADR 0885](0885-several-acts-in-one-app-are-asked-once.md),
[ADR 0896](0896-the-desk-says-what-an-act-may-cost.md) (a costly act asks at every call) and
[ADR 0616](0616-erises-character-rides-in-the-turns-context.md) (she asks in words before a risky act).
Amended by [ADR 1015](1015-a-mouse-act-goes-into-its-window-and-leaves-the-pointer-to-the-person.md): what only the
person's pointer does asks for it on a card, a small act too.

## Context and Problem Statement

The person asked Eris to open a page in their browser, and a card asked whether she may borrow the mouse and
the keyboard to go there. Another asked before a press on a link, as an element's number, with the words that it
cannot be undone. What was asked for is the yes to its ordinary steps, and a person who is asked about each of
them stops reading the cards that matter. How does Eris ask only about what really matters, and only once or
twice, without doing anything costly that nobody saw?

## Decision Drivers

* The person asked for a page, not for a talk about the mouse
* Paying, deleting, sending and running code stay the person's to allow
* The core decides from what the screen says, not the model from what it believes
* A card says truly how far a yes goes

## Considered Options

* Tell her in the prompt alone to ask less
* Give her a standing allowance for every app
* The core tells small acts from costly ones, and one yes covers more of the same in a request

## Decision Outcome

Chosen option: "the core tells small acts from costly ones". The cards came from the core, which no prompt
changes, and a standing allowance would say yes to a payment as well. It holds for Eris at `important`, her
default level; `every`, `never`, every other agent and a run nobody is there for (ADR 0664) are as before.

* **Small acts run.** An act is small when nothing the desk reads of what it reaches says that it costs anything
  (the risk table of ADR 0896), when it only moves or renames and replaces nothing, and when it closes a window or
  quits an app the plain way, since the app itself asks about what is not saved. She opens apps and pages, presses,
  types, scrolls and arranges windows with no card.
* **Her hands wait instead of asking.** A small act never borrows the mouse and the keyboard on a card. It waits
  until the person's hands rest for a second and gives up after thirty (ADR 0784).
* **Pages are read as the screen is.** `web.act` learns from the page what an act reaches: its kind and name, the
  form's button that Return presses, and the words round a button that only says yes. The same risk table reads
  them. A link to another page costs nothing unless its short name pays, deletes or sends. A cookie notice is no
  agreement. After the card, an element that is no longer the same is not pressed.
* **A question is in words, and read to its end.** The card names the element and its site. Below that stands the
  whole of a text the line cuts, or what a button that only says yes agrees to; a password stands nowhere. A page
  that could not be read and a form that may be sent again are said in words too, never as data. Her island shows
  the whole question, at rest and in her turn, and no number in it stands out but the one to say.
* **What still asks:** paying, deleting, sending and posting, running code, recording, permissions, installs and
  agreements, replacing a file, a password typed into its field, opening a script or an installer, a drag into a
  messenger or a mail, a button without a name in one of those, a forced quit, and a page that cannot be read.
* **One yes for more of the same.** A yes covers the same kind of cost in the same app or on the same site, or the
  same command, until the person's request is done. A payment, code, a plan (a yes to its own list) and what waits
  at every level (ADR 0470, ADR 0481, ADR 0892, ADR 0931) ask each time. The card says how far its Allow goes.
* **Her character.** She takes the likeliest reading and says what she chose. She asks in words only what changes
  the outcome and cannot be found out, one short question. What the desk holds on a card she does not ask about
  in words first, and she does none of it unasked.

### Consequences

* Good, because opening a page, searching and filling in a form raise no card, and a request that deletes ten mails
  raises one.
* Good, because a payment is asked for each time, by the name of its button.
* Bad, because a second message of the same request goes to whoever she writes to with no second card and no
  countdown (ADR 0786). The person can stop her at any time.
* Bad, because an icon with no name that costs something, outside a messenger and a mail, runs unless her brain
  says what it costs (`costs`, ADR 0896). The table's words are the desk's eight languages; another is not read.
* Bad, because a quit she was not asked for runs too. Her character says not to, and the app asks about what is
  not saved; what an app keeps without asking, such as a half-filled web form, is lost.

## More Information

`crates/desk-core/src/computer/small.rs`, `approval_given.rs`, `approval_level.rs`, `core_web_named.rs`,
`eris_persona.rs`; `crates/desk-spoken/src/risk/words.txt`;
`desktop/desk/shell/src/web_host/web_page_named.js`; `apps/permissions/ui/approval.js`.
