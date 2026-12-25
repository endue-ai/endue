---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# A line in the person's own messenger chat is their word to Eris

Builds on [ADR 0645](0645-a-paired-phone-talks-to-eris-over-the-local-network.md) (a paired phone's line is the
person's) and [ADR 0950](0950-eris-sends-a-mail-with-its-files-through-mail.md) (a send waits for the
person). Amends [ADR 0831](0831-each-errand-leaves-a-short-replay-kept-a-week-on-this-mac.md): a replay may go,
as a video, to the paired chat, and what the desk's app scripts do is in a replay too.

## Context and Problem Statement

Away from home, the person remembers a quote that must go out today. The file is on the computer at home. The
phone page works on the local network only, and chat apps are read every two minutes as data that is never a
command ([ADR 0501](0501-a-routine-starts-on-an-event-and-reads-it-as-data.md)). How does one line in the
messenger they already use reach Eris within a second, without a server of ours, without a stranger's message
ever counting as theirs, and without a message going out that they have not seen?

## Decision Drivers

* The first answer within a second of the line
* Only the person's own typed words are commands
* Nothing goes out that they have not seen as it will go out
* No server between, no port open, nothing to install on the phone

## Considered Options

* A Telegram bot the person makes, read by the desk itself with long polling
* A bot of endue's behind a relay server
* Reading the person's own account in a chat app through its window or its notifications

## Decision Outcome

Chosen option: "a bot the person makes". Long polling needs no address and no open port, an answer to a waiting
call comes at once, and nobody but the person and the messenger sees the chat. The spec names the service, so
another messenger is another host of the same `messenger.*`.

* **Whose words.** The token goes to the OS keychain and is never answered back or logged. A one-time link, five
  minutes long and shown as a QR code in Settings, pairs one private chat. From then on that person's typed text
  and presses there are the person's line, said through the runtime as one typed on the desk. A group, a channel,
  a bot and any other person get no answer; a forwarded message, a file and a picture are answered once that she
  does not take them as words, and what they say is not handed on. ADR 0501 stays as it is for every other chat.
* **The pace.** Half a second after the line, unless she answered by then, she says that she is on it and at what;
  a line that may be only talk waits six. What she does next follows as it changes, at most every three seconds,
  and silently; the end of the work rings.
* **What cannot be taken back is asked there.** The held call goes to the chat and not to the desk's island. A
  message is shown as a picture of what goes out: to whom, the subject, the text, the files. Only a word that
  sends ("보내", "send it") or the button sends it; a bare yes is asked again, a question leaves it waiting, and
  any other line takes it back and goes on to her. A line written before the question answers nothing. The other
  irreversible acts ask for a number that the chat shows. What the person set on the desk to need no question
  needs none here; nothing about the chat widens an approval.
* **A preview keeps to whom.** A held call's arguments over the preview's 4 KiB are shortened text by text, so a
  long letter no longer hides its address.
* **She knows they are away.** The desk context says that the line came through the messenger, and whether the
  screen is locked, so she points to no window and says at once what a locked screen keeps her from.
* **At the desk** her island shows that a request came and what it asks, what she does, that she asked in the
  messenger, and what came of it, each for its moment. Once somebody presses a key or a button there, a question
  that still waits is asked at the desk too.
* **What she did comes back.** Under her last message is "Watch what I did", when the turn left a replay. On the
  press the core draws the video with addresses and amounts hidden, sends it to the paired chat and deletes it. An
  agent still may not save or send a replay. For this, each step of the desk's scripts in Mail and Notes that does
  or finds something leaves pictures of the app's window in the turn's replay, never where the window is not on
  the screen or its text cannot be read, for then nothing says what to hide.
* **A computer that slept.** A line written more than five minutes before it is read is not done but asked about.
* **What she says first.** For twelve hours after the person last wrote there, a line she keeps for when they are
  away goes to the chat, when no phone page took it.

### Consequences

* Good, because it works on any network and any phone, with nothing of ours between.
* Good, because the draft and the "send" are one look and one word.
* Bad, because the messenger's servers carry the chat and can read it; Settings says so before the bot is
  connected.
* Bad, because making a bot is five steps in another app, and the computer must be on and awake.
* Bad, because whoever holds the unlocked phone holds the chat. They can ask and send as the person can, until
  Disconnect on the desk.
* Bad, because the words that send are lists in six languages; another way to say it is asked again.

### Confirmation

`crates/desk-messenger/tests` (pairing, whose words, late lines, a bad network),
`crates/desk-core/tests/messenger_host.rs` and `scripting_replay.rs`, `packages/runtime/src/messenger/*.test.ts`
(the chat from a line to "sent"), `packages/runtime/src/eris/far.test.ts` and `e2e/hud-messenger.spec.ts` (the
island). By hand: a real bot on a phone on another network; the first answer under a second; a mail with a file
sent on "send", and its replay watched in the chat.
