---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The endue account's Gmail and Outlook come to the desk's Mail

Builds on the endue binding ([ADR 0409](0409-a-connector-app-can-be-the-endue-accounts-connectors-as-data.md)),
the desk's own key for the account's connectors
([ADR 0407](0407-the-desk-uses-the-endue-accounts-connectors-with-a-key-of-its-own.md)), the social
networks' shared tools ([ADR 0410](0410-a-social-post-is-an-entry-with-a-social-profile.md)) and
the Mac's Mail in one press ([ADR 0818](0818-the-macs-mail-connects-to-the-desks-mail-in-one-press.md)).

## Context and Problem Statement

A person who connected Gmail or Outlook on endue.ai saw none of it in the desk's Mail: no
connector app brought the account's mail, and the account's mail tools differ by provider
(`gmail__search` answers one line per message with no thread, recipients or unread state;
`outlook__search` another shape; reading answers plain text). The social networks met the same
problem with three shared tools every network answers alike. How does the account's mail reach the
desk's Mail, and act through it, without the desk learning each provider?

## Decision Drivers

* The desk holds no provider's field: the same app for every mail provider endue AI serves
* The desk's Mail reads it as any connector's `message` items and acts through `*.mail.send`,
  `.mail.move` and `.mail.flag`
* The desk's key reads by default; it changes nothing in the account until the person does

## Considered Options

* Shared mail tools on endue AI and a connector app with no code (`binding: endue`)
* One connector app per provider over its own tools
* The desk's own IMAP client

## Decision Outcome

Chosen option: "shared mail tools", as the social networks have them. endue AI serves three tools
on every mail connector: `<type>__mail_read` (read: `messages` of a folder, newest first, with the
text cut, `since` and a cursor; `message`; `profile`), `__mail_update` (write: `flag` read or
flagged, `move` to inbox, archive, trash or junk) and `__mail_send` (send: plain text, a reply by
`reply_to` and its Message-ID). A moved message can be moved back, so moving to the trash is a
write, not a delete, and the family has no delete.

* `endue.mail-accounts` is a connector app with no code: every account connector that offers the
  three tools is an instance. A sync every five minutes reads the inbox (25 a page, 4 pages) and
  sent mail (2 pages) into `message` items with `raw.mailbox`, `flagged`, `cc`, `messageId`,
  `network` and `account`. Its three commands are the Mail app's actions; sending is irreversible.
* The desk's key may publish only with `connectors:send` and `connectors:write` both: the publish
  grant now asks endue AI for both, and a key made when it asked for send alone reports read only,
  so it is made again the next time the person publishes.
* The Mail app widens the key on the person's own send, move or mark (`account.connectors.enable`
  with `publish`, under `account:manage`), never on a message merely opened: marking read on open
  waits, quietly, until the key may publish.
* The connect card lists the account's mail second, after the Mac's Mail; it opens Settings ›
  Connections, where the endue account is turned on.

### Consequences

* Good, because a new mail provider on endue AI needs no change in the desk
* Good, because Today, search and Eris read the account's mail as any other
* Bad, because a sync reads only the inbox and sent mail, 100 and 50 messages at most, with cut text
* Bad, because these accounts send plain text only: an invitation's answer is not sent through them
* Bad, because the connector API is served on endue AI's development environment only for now

## More Information

`apps/mail-accounts/app.json`, `apps/mail/ui/key.js`, `actions.js`, `sync.js`, `connect.js`,
`connect-view.js`; `crates/desk-core/src/account_connectors.rs` (`wanted`, `powers`). Tests:
`crates/desk-core/tests/endue_mail.rs`, `apps/mail/tests/key.test.ts`, `connect.test.ts`,
`crates/desk-cli/tests/validate.rs`. endue AI side: the connector service's mail tools. Issue 1722.
Reading `since` the last sync was replaced by a whole read: ADR 0821.
