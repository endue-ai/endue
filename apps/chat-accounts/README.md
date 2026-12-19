# apps/chat-accounts

`endue.chat-accounts`, the chat accounts connected to your endue account (Slack, Telegram,
Mattermost), for the desk's Chat: a `connector` app with no code. Its `endue` block
(`specs/connector/v0`, ADR 0409, ADR 0820, ADR 0821) is what the core runs every 2 minutes, with
the desk's own key (ADR 0407), over every account connector that offers the four chat tools
(`<type>__chat_read`, `__chat_send`, `__chat_update`, `__chat_delete`). Each such connector is one
instance; connect, reconnect and remove them on endue.ai.

| Request (`chat_read`) | Brings in |
| --- | --- |
| `recent`, 50 a page, up to 4 pages | the newest messages of the account's conversations (channels, private ones, DMs, groups), read whole each time, as `message` items |

A message is what the desk's Chat reads from any chat connector: `title` its first line, `body`
the text (cut by endue AI), `from` the author's name, `receivedAt`, `unread`, `thread` (a reply's
root), `deepLink`, and in `raw` `channel`, `channelName`, `channelKind`, `platform` (slack,
telegram…), `account`, `workspace`, `topic`, `self`, `mentioned`, `replyCount`, `broadcast`,
`reactions`, `attachments`, `editedAt`, `pinned`, `bot`, `handle` and `cut`. An id is the
account's own, unique across its conversations.

| Command | Tool, `operation` |
| --- | --- |
| `.chat.send` `{ instance, channel, text, thread? }` | `chat_send`, `post` |
| `.chat.react` `{ instance, channel, id, emoji, on }` | `chat_send`, `react` |
| `.chat.read` `{ instance, channel, id }` | `chat_update`, `read` |
| `.chat.edit` `{ instance, channel, id, text }` | `chat_send`, `edit` |
| `.chat.delete` `{ instance, channel, id }` | `chat_delete`, `delete` |

All but `read` are `irreversible`, so an agent's call waits for the person (ADR 0078); each call
carries one `Idempotency-Key`. A network that cannot do one (a bot that marks nothing read)
answers `unsupported`, said in the tool's words.

It asks for no permission: the core makes every call. Sending, reacting, editing and marking read
need the key to publish, deleting to delete; the Chat app asks to widen it the first time the
person does one. With the account's connectors off in Settings › Connections, the instances are
`paused` and say so.
