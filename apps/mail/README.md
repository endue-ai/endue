# apps/mail

`endue.mail`, the mail surface, in the community folder format and on the public SDK only. One `center`
surface shows the `message` items of the desk's index (ADR 0032) as threads in mailboxes (Inbox, Unread,
Flagged, Sent, Drafts, Archive, Trash, Junk), opens a message, writes replies, forwards and new mail,
and answers meeting invitations. Its page takes every colour, font, size and radius from the theme
(`tests/theme.test.ts`). Requirements, decisions and the road ahead: `docs/ko/mail-requirements.md`.

The app reads but never writes the index: every change goes through the commands the mail
connector provides, as ADR 0032 says. A connector `acme.imap` that brings messages in provides
`acme.imap.mail.send { instance, to, cc, bcc, subject, body, inReplyTo, references, replyTo, calendar }`,
`acme.imap.mail.move { instance, id, mailbox }` (a role: inbox, archive, trash, junk) and
`acme.imap.mail.flag { instance, id, unread, flagged }`. Buttons for actions a connector lacks are off.
In `raw` the app reads `mailbox` (a role, inbox when absent), `flagged`, `cc`, `attachments`
(`{ name, mime, size }`), `calendar` (the text/calendar part, as text), `messageId`, `inReplyTo`, `references`.

A text/calendar part shows as an invitation card: when (in the person's zone, with the organizer's
zone when it differs), where, who, the rule as written. Accept, Maybe and Decline send an iTIP
`METHOD:REPLY` (RFC 5545, RFC 5546) through the connector as iMIP (RFC 6047), with the subject
`Accepted: <summary>`. The attendee is found among the invitation's attendees by the person's
addresses (`endue.mail.addresses`), else by the message's recipients.

Keyboard: `j` `k` or arrows move, Enter opens, `r` `a` `f` reply, reply all and forward, `e` archives,
`#` trashes, `s` flags, `u` toggles unread, `c` composes, `/` searches, `y` `m` `n` answer an invitation,
`Mod+Enter` sends, Escape puts the composer away (a blank draft is not kept). Chords reach the desk. Discard
asks first when the draft holds text (agents' `endue.mail.discard` does not); dates follow the system locale.

| Permission | Why |
| --- | --- |
| `data:read` (`message`; `person` of `desk.contacts`) | List, search and follow messages in the index, asked once on a refusal; suggest To, Cc and Bcc from the contacts when granted, never asked (ADR 0482) |
| `cmd:invoke` (`*.mail.send`, `*.mail.move`, `*.mail.flag`, `desk.palette.pick`, `desk.settings.open`) | Act through the connector; ask for search words; open Settings › Connections from the connect card |
| `ui:notify`; `connector:manage`; `account:manage` | Say that new mail arrived, when `endue.mail.notify` is on; with no account connected, show the ways to connect (`connector.list`), the Mac's Mail first, connected in one press (`connector.connect` of the built-in `desk.apple-mail`, ADR 0818); change the endue account's mail (`endue.mail-accounts`) once the desk's key may publish, widened on the person's own send, move or mark (ADR 0819) |

Eris reads `latest`, `find`, `read` and `draft`. She can `compose` and `edit-draft` for review, or use the approved `send-message` for a new mail, reply or forward. `move { source, id, mailbox }` and the reader both return mail from Archive or Trash to Inbox (ADR 0387). Settings
`endue.mail.{page,notify,mark-read,signature,addresses}`; the store keeps `view`, `drafts`, `answers`.

```bash
pnpm exec vitest run apps/mail
cargo run -p desk-cli -- app validate apps/mail
```
