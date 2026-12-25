---
status: accepted
date: 2026-12-11
decision-makers: Team endue
---

# Contacts are read-only person items, and Eris finds a few at a time

## Context and Problem Statement

Nothing on the desk read the system's contacts, so "mail the minutes to my accountant" had no
address and "whose number is this" had no answer (#1094, ED-11, #1106). A contacts book is
personal data about other people: notes, birthdays and photos say more than the person may want an
agent or an app to see, and a whole book in one brain turn, or kept in Eris's memory, would carry it
off. How do the desk, Eris and the apps read contacts, and how much?

## Decision Drivers

* The OS is asked once, at connect, as for the calendar (ADR 0036's built-ins)
* Only name, addresses, numbers and organisation unless the person turns more on
* Apps read through `data:read` for the source, as every other item
* An agent gets the few best matches, never the book, and nothing of it stays in memory unasked

## Considered Options

* A bridge method `contacts.search` under a new permission
* `person` items from a built-in connector, with a find command for agents
* Items only, Eris reading them through `data.query`

## Decision Outcome

Chosen option: "`person` items from a built-in connector, with a find command", because
`specs/item/v0` already has `person` (`emails`, `phones`, `org`, `body`) and the find is a command
the core registers, as `desk.calendar.save` (ADR 0481), so no spec changes.

* **Source.** desk-sys `contacts` (feature `contacts`): `ContactsSource { authorization,
  request_access, contacts(Fields) }`, the Contacts framework on macOS (objc2-contacts), a
  `FakeContacts`, `unsupported` on Windows and Linux. Without the OS's access a read is
  `permission_denied` and never reaches the store.
* **Connector.** `desk.contacts` is a built-in like `desk.calendar`: one instance `default`, resource
  `person`, the OS asked only on connect, a sync every 15 minutes; a refusal leaves the instance in
  `error` with where to change it. Settings `notes`, `birthdays` and `photos` (booleans, all off)
  bring the note as `body`, the birthday as `raw.birthday` (`YYYY-MM-DD`, or `--MM-DD` without a
  year) and the photo as a `data:` URL thumbnail of at most 64 KiB in `raw.photo`; turning one on is
  a reconnect with it set. Fields that are off are never read from the OS.
* **Find.** While connected the core registers `desk.contacts.find { text, limit? }` (provider
  `desk.contacts`, `readOnly`, offered to agents) and answers it on a thread from the synced items
  only. Rank: exact name, name start, word start, name contains, organisation, address, number (by
  digits, so any format matches; a leading 0 and a country code share their tail). `limit` is 5 by
  default and at most 10; `more` says how many others matched. The answer never holds a photo and
  carries `from: "contacts"`, so a brain takes it as data (ADR 0440). Eris runs it without a scope
  prompt or card: it reads only.
* **Memory.** A turn whose steps ran `desk.contacts.find` keeps its episode with the answer replaced
  by "(answered from the contacts)". A fact about a person is kept only through `desk-remember`,
  which waits for the person (ADR 0096).
* **Mail.** Mail declares `data:read` for `person` items of `desk.contacts` and offers
  `Name <address>` under To, Cc and Bcc through a `datalist`. Refused or absent, it suggests
  nothing, asks nothing and says nothing. Chat has no recipient field and gains nothing.

### Consequences

* Good, because "my accountant's address" is one read-only call that answers a handful of people.
* Good, because notes, birthdays and photos stay on the Mac until the person turns each on.
* Good, because an app sees contacts only with a grant for that source, like any item.
* Bad, because the episode loses the answer's words even when they were harmless; the person can ask
  Eris to remember what matters.
* Bad, because a contact's later change reaches the desk only at the next sync (15 minutes).
* Writing contacts is out, and Windows and Linux stay `unsupported`.

## More Information

`crates/desk-sys/src/contacts.rs` (and `contacts/`), `crates/desk-core/src/core_contacts.rs`,
`contacts_items.rs`, `core_builtins.rs`, `eris_context.rs`; `crates/desk-boot/src/boot.rs`; the
macOS `Info.plist` (`NSContactsUsageDescription`); `apps/mail/ui/recipients.js`. Follows ADR 0036
(built-in connectors), 0440 (tool results as data), 0096 (memory), 0481 (core-registered commands).
