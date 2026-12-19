---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The Mac's Mail connects to the desk's Mail in one press

Builds on the desk's own scripts for macOS's apps
([ADR 0765](0765-the-desk-reaches-macos-apps-through-its-own-scripts.md)), the built-in connectors
over the OS's own data ([ADR 0403](0403-local-agent-sessions-are-items-of-a-built-in-connector.md),
[ADR 0482](0482-contacts-are-read-only-person-items-and-eris-finds-a-few.md)) and the calendar
connected in the setup walk
([ADR 0816](0816-a-calendar-turned-on-in-the-walk-is-connected-and-she-says-tomorrow.md)).

## Context and Problem Statement

The desk's Mail app shows `message` items from the index, and only a connector brings them. A new
desk has none: the app opens on an empty list and a line pointing at Settings › Connections, where
the person finds connectors by name and, for mail, a server address and a password. Most Macs
already have their mail in Mail, signed in, and Eris already reads it through the desk's scripts
(`mail.find`, `mail.read`), one message at a time for a turn. How does a person see their mail in
the desk's Mail, the first time they open it?

## Decision Drivers

* One press from the Mail app, without leaving it and without typing a password
* No script text from a caller, and macOS's question asked once, right after the press (ADR 0765)
* Reading changes nothing in Mail: no message is marked read, nothing is sent
* A closed Mail is not opened behind the person's back by a sync

## Considered Options

* A built-in connector `desk.apple-mail` over a script that reads Mail's inbox
* An IMAP connector that asks the person for a server and a password
* Eris reading the inbox for the Mail app on request, with no items in the index

## Decision Outcome

Chosen option: "a built-in connector `desk.apple-mail`", titled Mail on this Mac, resource
`message`, one instance `default`, offered only where the core has a scripting source (macOS).

* desk-sys ships one more read script, `mail.inbox`: the inbox's messages of the last 30 days,
  newest first, at most 60, with the text, To, Cc and account of the newest 25 (each text cut at
  8,000 characters). It reads the same fields `mail.find` does and marks nothing read.
* Connecting is the press: when Mail is closed the desk opens it in the background
  (`open -g -b com.apple.mail`, the trait's new `launch`), waits up to 20 s for it to answer, then
  asks macOS for Automation of Mail once. A refusal leaves the instance in `error`, saying where in
  System Settings to allow it; a later sync finds access by itself.
* A sync every five minutes runs the script and writes the inbox as items: the subject as the
  title, the sender as a person, the first line of the text as the snippet, Mail's own message id
  in `raw` and a `message://` link. A message whose text is past the newest 25 keeps the text an
  earlier sync read. While Mail is closed a sync runs nothing and opens nothing: the items stay,
  and the instance says Mail is closed until it answers again.
* The Mail app, with no account, shows a card in place of its lists: the ways to connect, the Mac's
  Mail first and recommended with its one button (`connector.connect`), the other mail connectors
  routed to Settings › Connections, and a faded preview of what the inbox will look like. The card
  goes when the first message comes.

The connector has no actions: the desk reads the Mac's mail and never sends or moves it, so the
reader's reply, move and flag stay disabled for these messages, each saying why, as for any
connector without them. An IMAP connector needs a password typed
into the desk and an IMAP client in Rust for each provider's quirks, for mail the Mac already
holds. Eris reading on request leaves the Mail app empty and asks a brain for a list the index can
keep.

### Consequences

* Good, because a Mac with Mail set up shows its inbox in the desk's Mail after one press and one
  macOS question
* Good, because the items are in the index, so search, the morning card and Eris read them as any
  other connector's mail
* Good, because the connect press is the only time the desk opens Mail
* Bad, because only the inbox of the last 30 days comes, at most 60 messages, and only the newest
  25 have their text
* Bad, because replying, moving and flagging stay in Mail: the desk's reader shows these messages
  read-only, and opens no `message://` link (it opens web links only)
* Bad, because a message read in Mail shows read in the desk only at the next sync, up to five
  minutes later
* Bad, because Gmail and Outlook through the endue account, and chat, are still connected in
  Settings › Connections; the card routes them there

## More Information

`crates/desk-sys/src/scripting/mail_inbox.js`, `scripting.rs` (`MAIL_INBOX`, `Scripting::launch`),
`scripting/osascript.rs`, `scripting/fake.rs`; `crates/desk-core/src/core_apple_mail.rs`,
`mail_items.rs`, `builtin_kinds.rs`, `core_builtins.rs`, `core_scripting.rs` (`run_script`);
`apps/mail/ui/connect.js`, `connect-view.js`, `connect.css`. Tests:
`crates/desk-sys/tests/scripting_mail_inbox.rs`, `crates/desk-core/tests/apple_mail.rs`,
`apps/mail/tests/connect.test.ts`. Issue 1720.
