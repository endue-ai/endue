---
status: accepted
date: 2026-12-17
decision-makers: Team endue
---

# Eris answers in text only when the person chooses it

Amends [ADR 0502](0502-eris-speaks-up-as-the-profile-says.md) (her manner, whose `voice` says
whether she speaks aloud) and [ADR 0604](0604-a-small-hud-over-other-apps-shows-what-eris-heard.md)
(her HUD over other apps).

## Context and Problem Statement

Whether Eris says her lines aloud is the active profile's `eris.manner.voice`. A profile is a whole
way of working (its apps, its triggers, how she speaks first), so it is the wrong lever for "I am in
a meeting", "I am in a library" or "I am on a call": the person wants her answers on the screen, now,
in whatever profile they are in, and back aloud later. How do they choose text only in one step, and
how do they switch it back without opening a profile?

## Decision Drivers

* One choice that holds whatever the profile says, and stays until the person changes it
* Every line of hers keeps to it: answers, acks, questions, promises, news she speaks first
* Switching is one step: a row in Settings, a command, or a few words typed or spoken
* Eris cannot change it herself
* In text only the line on the screen must stay long enough to read

## Considered Options

* A desk setting, `desk.eris.answers` (`voice` or `text`), that her manner reads
* A profile of its own for quiet use
* The system's mute, or turning her voice off in Settings › Eris voice

## Decision Outcome

Chosen option: "a desk setting her manner reads", because every line she says aloud already asks
`mannerOf(...).voice` first, so one place keeps all of them on the screen.

* `desk.eris.answers` is `voice` (the default: aloud as the profile allows, and on the screen) or
  `text` (on the screen only). It is protected like her approvals: only the person changes it.
* The desk keeps it in its store (`answersInText`), and `mannerOf` gives `voice: false` while it is
  `text`, whatever the profile says. Her spoken answers, her acks, the queue of her sentences, her
  questions and countdowns (ADR 0621, ADR 0786), her promises, her news and her briefing all read
  that, so none of them is voiced. Her earcons keep their own switch (ADR 0603).
* Settings › Eris voice has the choice under her manner ("Aloud and on screen" or "Text only").
  Search Desk has `desk.eris.answer-text` and `desk.eris.answer-voice`. "글로만 답해", "answer in
  text only", "말로 답해", "answer aloud" and their kind in the six languages switch it, typed or
  spoken, without a brain, and she says so: on the screen once it is text.
* In text only her HUD keeps her last line 70 ms a character (at least the usual 3 s, under 10 s for
  its longest line) instead of 3 s.
* The two commands are not offered to agents, so Eris cannot switch it on her own.

### Consequences

* Good, because the person picks text only once and every line of hers keeps to it, in any profile.
* Good, because switching back is two words, and nothing about the profile changes.
* Bad, because a person who forgets the switch hears nothing from her: the row in Settings and her
  line when it switches are the only reminders.
* Neutral, because her ear still listens as before: text only is about how she answers, not how she
  hears.

### Confirmation

`packages/runtime/src/eris/answers.test.ts` (the words in six languages and nothing else, the voice
off whatever the profile says and back, the two commands and their lines, the spoken line answered
without a brain, the typed route, the HUD's reading time);
`packages/runtime/src/settings-ui/eris-voice.test.ts` (the row, its choices and Search Desk). By hand
on a Mac: choose Text only, ask Eris something by voice and see the answer with no sound, then say
"말로 답해" and hear the next one.

## Pros and Cons of the Options

### A desk setting her manner reads

* Good, because one gate covers every voiced line, now and later.
* Bad, because it is one more setting next to the profile's `voice`.

### A profile of its own for quiet use

* Good, because nothing new is needed.
* Bad, because switching profile changes the apps, triggers and the rest of the desk too.

### The system's mute, or her voice off in Settings

* Good, because it exists today.
* Bad, because mute silences every app, and her voice setting is a choice of voice, not of whether
  she uses it; neither switches by a word.
