---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris prepares what the person promises in a call while it goes on

Builds on [ADR 0850](0850-live-subtitles-hear-one-app-through-a-core-audio-tap.md) (live subtitles)
and [ADR 0950](0950-eris-sends-a-mail-with-its-files-through-mail.md) (a mail with its files). Amends
[ADR 0786](0786-her-own-send-counts-down-instead-of-asking-for-the-number.md) (what holds a send that
counts down) and [ADR 0920](0920-her-island-shows-allow-and-dont-allow-and-a-spoken-go-ahead-counts.md) (what her
island shows with a question).

## Context and Problem Statement

A call ends with things the person said they would do: send a quote today, meet on Tuesday at ten.
Until now Eris listed them in the call's summary, and the work began after the call. The person
already said what they want done, in their own words, while she was listening. How does she do it
during the call, so that only a yes is left at the end, without acting on what somebody else said,
making up a price or sending anything unasked?

## Decision Drivers

* Only the person's own words commit them; what the others say is what a promise is about
* What was not said is left blank, never made up
* Nothing leaves the computer without a yes for exactly that
* The person is talking: nothing takes the focus, covers the call or makes a sound
* The wait after a promise is under a second before something shows

## Considered Options

* Each of the person's lines is read for a promise as it is translated, and the work starts at once
* The summary at the end lists the promises, and the work starts then
* A turn of Eris's own loop for each promise, with all her tools

## Decision Outcome

Chosen option: promises are read line by line. The person's line goes to the brain anyway for its
translation, so the same answer carries what it promises, with no second wait; in a call nobody has
to translate, only a line that has a word promises are made with is asked about. A turn of her loop
could do more, but nobody watches it during a call: the desk's own code makes a fixed set of things
and can do nothing else.

* **What she makes.** A sheet (a quote, an estimate), a document, an invitation, a message. Anything
  else, and a meeting without a day and an hour, goes to the call's to-dos. Eight a call at most.
* **Whose words.** The microphone is the person's; a line of it that repeats the others' latest
  words is their voice from the speakers and counts for nothing.
* **Consent.** One question the first time, after the subtitles': it says that the microphone is
  heard. The settings are `desk.eris.subtitles.promises` (on) and
  `desk.eris.subtitles.promises-allowed` (the yes, which only the person sets). After the yes the
  desk asks to read events and the person's documents, downloads and desktop, for earlier quotes.
* **Never made up.** Prices, amounts and dates come from the call or those files. The draft names
  what it left blank, and the island shows it. Whom it goes to is someone in the calendar's event or
  the one contact with that name; two that fit are nobody, and then it stays a draft.
* **Where.** Files go to `~/.desk/drafts/<day and time>/`; the runtime may write there and nowhere
  else of the person's. A cell never starts a formula. A window the desk opens for a draft goes
  beside the call's window (`AudioAppHeard.over` says where that lies over the desk) and the focus
  goes back; a window the person had stays where it was.
* **What is seen.** Each promise is one of her tasks, so her thread runs to the window and its edge
  glows while she works in it. A sheet opens at once with its heading, and its cells fill in within
  3.6 seconds. The rows under the subtitles say how each goes.
* **The end.** When the call ends and all is ready, her island asks once about all of it, each thing
  with its value or the people it goes to. A yes counts down three seconds, or fewer where the
  person set fewer (`desk.eris.send-pause`): they already read what goes and said yes to it. "Let me
  look first" brings the drafts to the front and asks again after.
* **A question's own island.** `Ask.island` gives a question its own state, facts and button words,
  and `Ask.reads` the answers in its own words. While it counts down one button stops it.
* **Closing the island holds a send** that counts down, for every send: it was the one gesture that
  looked like "no" and did nothing.
* The meeting goes in the calendar the call's event is in, once its invitation is sent. The
  invitation is an `.ics` file that publishes the event; a request for a reply names an organizer's
  address, and the desk does not know the person's.

### Consequences

* Good, because after the call one word is left to say, and everything it sends was on the screen.
* Good, because a promise that nobody could prepare is still in the to-dos.
* Bad, because the others are not told that their words are heard, as with subtitles: the question
  says what is heard, and telling them is up to the person.
* Bad, because a sheet goes as CSV and a document as Markdown, not as Excel or PDF.
* Bad, because sending needs Apple's Mail; elsewhere the drafts stay on the desk.

## More Information

`packages/runtime/src/subtitles/promises.ts` and `promise-ear.ts` hear them,
`packages/runtime/src/promised/` makes and sends them. A whole call is run in
`promised/call.test.ts`; the island is drawn in `packages/runtime/e2e/hud-promised.spec.ts`.
