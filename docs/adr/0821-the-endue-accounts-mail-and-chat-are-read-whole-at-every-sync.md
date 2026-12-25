---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The endue account's mail and chat are read whole at every sync

Changes how `endue.mail-accounts` ([ADR 0819](0819-the-endue-accounts-gmail-and-outlook-come-to-the-desks-mail.md))
and `endue.chat-accounts` ([ADR 0820](0820-the-endue-accounts-chat-comes-to-the-desks-chat.md))
read, over the endue binding ([ADR 0409](0409-a-connector-app-can-be-the-endue-accounts-connectors-as-data.md)).

## Context and Problem Statement

Both apps read `since` the last good sync, and the binding never removes an item from a sync that
reads since (`reads_since`): the read only adds and changes. A message the endue tools answer
`since` is one that arrived (mail) or arrived or was edited (chat) after that time. A message
archived, read or deleted on the phone is none of those, so the desk kept it unread and in the
inbox for good. The desk's own move, mark or delete shows at once in the app but is not written
to the index; it was meant to come back through the next sync, which never brought it, so the
message came back on the next open. How do the two apps follow what changed to older messages?

## Considered Options

* Read the same window whole at every sync, with no `since`
* Write the desk's own changes into the index after each action
* Keep `since` and read whole once in a while

## Decision Outcome

Chosen option: "read whole", because the binding already does the rest: a sync that reads no
`since` and ends complete removes the items it no longer saw, and writes only the items that
changed. The window stays what the apps read: the newest 100 messages of the inbox and 50 sent
(mail, every 5 minutes), the newest 200 messages across the conversations (chat, every 2 minutes).
Writing the desk's own changes would still miss what changed elsewhere, and a whole read now and
then needs a second kind of request the binding does not have.

### Consequences

* Good, because a message read, moved or deleted anywhere follows within one sync, and so does the
  desk's own change (Outlook gives a moved message a new id: the old one leaves, the new one joins
  when it is in the window)
* Good, because no code changed: two manifests lose their `since` argument
* Bad, because every sync reads all its pages: 6 calls for mail and 4 for chat, where `since`
  mostly needed 2 and 1
* Bad, because a message older than the window leaves the desk, though it is still in the account

## More Information

`apps/mail-accounts/app.json`, `apps/chat-accounts/app.json`; `crates/desk-core/src/endue_binding.rs`
(`reads_since`) and `core_endue_sync.rs` (`remove`). Tests: `crates/desk-core/tests/endue_mail.rs`
and `endue_chat.rs` (`every_sync_reads_…_whole_…`). Issue 1726.
