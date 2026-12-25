# desk-friends

The Erises of the person's friends (ADR 0963), over endue AI's relay for local agents. Layer: Rust, in
the desk's process; the core only holds its `FriendsHost` and answers `friends.*` to the runtime alone.
Nothing is read until the person gives their Eris a handle in Settings › Connections › Friends, and
nothing ever listens on this computer.

## Public API

- `Friends::new(desk, account, keychain, Options)`: the host. `account` is the platform with the
  person's session, which makes the handle and accepts callers; the relay's own token is kept in the OS
  keychain, and `friends.json` (mode 0600) keeps who is known, who waits and what is on its way. It
  reads by one long poll, begun when the runtime first asks `friends.status`, and implements
  `desk_core::FriendsHost`. The boot attaches it with `Core::set_friends`.
- `Desk`: what it asks of the desk: tell of a change, hand on a message or an answer, a log entry.
  `CoreDesk` is it over a `Core`.
- `wrap_data`, `read_data`, `wrap_answer`, `read_answer`, `plain`: a `FriendMessage` on the wire. It goes
  as a data part beside a line of English for an agent that is no Eris; an answer is text whose last line
  is `endue-eris/1 {json}`, as the relay gives the sender only text back.
- Whose word counts: a friend the person accepted, by the address endue AI vouches for. One who takes the
  name of another friend goes by the handle too. Of what they write only the closed shapes of
  `FriendMessage` are read, every field checked (lengths, one line that hides nothing, times that are not
  over, an app's files and size, ADR 0964); anything else is turned away and logged without its words.
- A message with an `until` is tried again while the friend's Eris is not running, across restarts. One
  that comes twice is read once. A handle that another computer of the person's reads is refused, since
  the two would share its messages.

What is asked and what a message means is the runtime's: `packages/runtime/src/friends`.

## Test

`cargo test -p desk-friends`: `tests/support` runs two desks against `desk_platform::fake::FakeRelay`;
no test reaches the network.
