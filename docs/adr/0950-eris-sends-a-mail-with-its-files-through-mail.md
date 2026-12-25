---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris sends a mail with its files through Mail, as a send of its own

Amends [ADR 0765](0765-the-desk-reaches-macos-apps-through-its-own-scripts-asked-app-by-app.md) (a
mail was only ever drafted, and a closed app never opened).

## Context and Problem Statement

`desk.apple-mail.draft` opens a message in Mail and the person sends it. That is one step too many
where the person already said "send it": the quote they promised in a call, an invitation, a report
someone waits for. A draft also carried no file, so the one thing most mails of this kind are about
had to be attached by hand. And what comes attached to a message could not be reached at all. How
does Eris send a mail with its files, and take the files of one, without making a send look like
less than it is?

## Decision Drivers

* A send cannot be taken back: it is always told apart from a draft
* A file leaves the computer only when the caller could read it already
* No window opens over what the person is doing
* No caller ever sends script text (ADR 0765)

## Considered Options

* `desk.apple-mail.send` and `desk.apple-mail.save-files`, two more of the desk's own scripts
* A `send: true` argument on `desk.apple-mail.draft`
* SMTP from the desk, with the account's password in the keychain

## Decision Outcome

Chosen option: two more scripts. A command of its own has a risk of its own (`send`), so every
caller, card and countdown (ADR 0786) knows it for a send without reading its arguments, and a
grant for drafts never covers one. SMTP would ask the person for a password Mail already holds.

* `desk.apple-mail.send {to, cc?, subject?, body?, attachments?}` sends from the person's default
  account with no window. An agent's call waits for the person as any send does.
* `desk.apple-mail.draft` takes `attachments` too, and still only opens the message.
* `desk.apple-mail.save-files {id, names?}` puts a message's files in a folder of their own under
  Downloads and answers their paths. It changes nothing in Mail; its risk is `local`.
* The core checks each attachment before Mail hears of it: an absolute path or one under `~`, a
  file, covered by an `fs:read` grant of the caller, and at most 18 MB together (Mail accounts refuse
  around 20 to 25 MB once a file is encoded). One that fails sends nothing.
* A write opens Mail when it is closed, behind the app in front; a read still never does.
* A message Mail does not take is an error, and is not tried again: a second try could send twice.

### Consequences

* Good, because a mail with its files goes with one yes.
* Bad, because Mail answers that it took the message, not that it arrived: a server that is offline
  leaves it in Mail's Outbox, where the person sees it.
* Bad, because this is Apple's Mail on macOS only; elsewhere the desk's own mail app sends.

## More Information

The scripts are run in Node against a stand-in for Mail (`crates/desk-sys/tests/scripting_mail.rs`);
sending from a real Mail is checked by hand (`docs/qa/`).
