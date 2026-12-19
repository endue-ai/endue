---
status: accepted
date: 2026-12-18
decision-makers: Team endue
---

# The endue account's chat comes to the desk's Chat

Builds on the endue binding ([ADR 0409](0409-a-connector-app-can-be-the-endue-accounts-connectors-as-data.md)),
the desk's own key for the account's connectors
([ADR 0407](0407-the-desk-uses-the-endue-accounts-connectors-with-a-key-of-its-own.md)) and the
account's mail in the desk's Mail
([ADR 0819](0819-the-endue-accounts-gmail-and-outlook-come-to-the-desks-mail.md)).

## Context and Problem Statement

A person who connected Slack, Telegram or Mattermost on endue.ai saw none of it in the desk's Chat:
no connector app brought the account's conversations, and each network's tools answer in their own
shape (Slack reads one channel by its id, Telegram answers the bot's updates, Mattermost posts by
team). The account's mail met the same problem with shared tools every provider answers alike. How
does the account's chat reach the desk's Chat, and act through it, without the desk learning each
network?

## Decision Drivers

* The desk holds no network's field: one app for every chat network endue AI serves
* The desk's Chat reads it as any connector's `message` items and acts through `*.chat.send`,
  `.chat.react`, `.chat.read`, `.chat.edit` and `.chat.delete`
* The desk's key reads by default; it changes nothing in the account until the person does

## Considered Options

* Shared chat tools on endue AI and a connector app with no code (`binding: endue`)
* One connector app per network over its own tools

## Decision Outcome

Chosen option: "shared chat tools", as mail has them. endue AI serves four tools on every chat
connector: `<type>__chat_read` (read: `recent`, the newest messages across the account's
conversations with `since` and a cursor; `channels`; `thread`; `profile`), `__chat_send` (send:
`post`, a reply by `thread_id`; `edit`; `react`), `__chat_update` (write: `read`) and
`__chat_delete` (destructive: `delete`). A network that cannot do one answers `unsupported`.

* `endue.chat-accounts` is a connector app with no code: every account connector that offers the
  four tools is an instance. A sync every two minutes reads `recent` (50 a page, 4 pages) into
  `message` items with `raw.channel`, `channelName`, `channelKind`, `platform`, `account`,
  `mentioned`, `reactions` and the rest. Its five commands are the Chat app's actions; all but
  marking read are irreversible.
* Sending, reacting, editing and marking read need the key to publish (`connectors:send` and
  `connectors:write`, ADR 0819); deleting needs it to delete. The Chat app widens the key for the
  one it needs on the person's own action (`account.connectors.enable`, under `account:manage`),
  never on a conversation merely opened: marking read on open waits, quietly, until it may.

### Consequences

* Good, because a new chat network on endue AI needs no change in the desk
* Good, because Today, search and Eris read the account's chat as any other
* Bad, because a sync reads at most 200 recent messages, with cut text
* Bad, because a bot account (Telegram) sees only what is sent to the bot, and marks nothing read
* Bad, because the connector API is served on endue AI's development environment only for now

## More Information

`apps/chat-accounts/app.json`, `apps/chat/ui/key.js`, `actions.js`, `sync.js`, `writing.js`.
Tests: `crates/desk-core/tests/endue_chat.rs`, `apps/chat/tests/key.test.ts`,
`crates/desk-cli/tests/validate.rs`. endue AI side: the connector service's chat tools. Issue 1724.
Reading `since` the last sync was replaced by a whole read: ADR 0821.
