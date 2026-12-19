# apps/mail-accounts

`endue.mail-accounts`, the mail accounts connected to your endue account (Gmail, Outlook), for the
desk's Mail: a `connector` app with no code. Its `endue` block (`specs/connector/v0`, ADR 0409,
ADR 0819, ADR 0821) is what the core runs every 5 minutes, with the desk's own key (ADR 0407),
over every account connector that offers the three mail tools (`<type>__mail_read`,
`__mail_update`, `__mail_send`). Each such connector is one instance; connect, reconnect and
remove them on endue.ai.

| Request (`mail_read`, `messages`) | Brings in |
| --- | --- |
| `folder: inbox`, 25 a page, up to 4 pages | the newest of the inbox, read whole each time, as `message` items |
| `folder: sent`, 25 a page, up to 2 pages | sent mail, the same way |

A message is the item the desk's Mail reads from any connector: `title` the subject (empty when it
has none), `from`, `to`, `receivedAt`, `unread`, `snippet`, `body` (plain text, cut by endue AI),
`thread`, `deepLink` (the message on the provider's web), and in `raw` `mailbox`, `flagged`, `cc`,
`messageId`, `inReplyTo`, `references`, `cut`, `attachments`, `network` (gmail, outlook) and
`account` (the connector's display name).

| Command | Tool, `operation` |
| --- | --- |
| `endue.mail-accounts.mail.send` `{ instance, to, cc?, bcc?, subject, body, inReplyTo?, references?, replyTo? }` | `mail_send` |
| `endue.mail-accounts.mail.move` `{ instance, id, mailbox }` (inbox, archive, trash, junk) | `mail_update`, `move` |
| `endue.mail-accounts.mail.flag` `{ instance, id, unread?, flagged? }` | `mail_update`, `flag` |

Sending is `irreversible`, so an agent's call waits for the person (ADR 0078); moving and marking
can be undone, and a message moved to the trash can be moved back. Every call carries one
`Idempotency-Key`. These accounts send plain text only: an invitation's answer is not sent here.
Outlook answers a send with no id, and a moved message gets a new id; the next sync follows.

It asks for no permission: the core makes every call. Sending, moving and marking need the key to
publish (`connectors:send` and `connectors:write`); the Mail app asks to widen it the first time
the person does one. With the account's connectors off in Settings › Connections, the instances are
`paused` and say so.
