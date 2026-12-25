# desk-messenger

The person's chat with Eris in their messenger (ADR 0960): Telegram, over a bot the person made.
Layer: Rust, in the desk's process; the core only holds its `MessengerHost` and answers
`messenger.*` to the runtime alone. Nothing is read until the person connects a bot in
Settings › Connections › Messenger, and nothing ever listens on this computer.

## Public API

- `Messenger::new(desk, Options)`: the host. It keeps the bot's token in the OS keychain and
  `messenger.json` (mode 0600: the bot's name, the paired chat, the last update read), holds one
  long poll open, pairs the first private chat that opens a one-time link within 5 minutes, and
  implements `desk_core::MessengerHost`: a message with buttons, a picture or a video, an edit,
  "typing". The boot attaches it with `Core::set_messenger`.
- `Desk`: what the chat asks of the desk: hand on a line, tell of a change, a log entry. `CoreDesk`
  is it over a `Core`.
- What is the person's word: text they typed in the paired private chat, and their presses of her
  buttons there. A forwarded message, one written through another bot and anything that is no text
  arrive without their words (`forwarded`, `other`); a group, a channel, a bot and any other person
  get no answer. A message written more than five minutes before it was read is `late`.
- The token is part of every URL, so a failed call says only which `Fault` it was. Her `**bold**`
  and `` `code` `` are drawn as such and everything else is escaped.

What the chat says is the runtime's: `packages/runtime/src/messenger`.

## Test

```bash
cargo test -p desk-messenger
```

`tests/support` is a messenger on 127.0.0.1 that keeps each call; no test reaches the network.
