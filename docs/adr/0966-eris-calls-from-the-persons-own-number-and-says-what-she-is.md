---
status: accepted
date: 2026-12-24
decision-makers: Team endue
---

# Eris calls from the person's own number, says what she is, and decides nothing the person did not

Builds on [ADR 0850](0850-live-subtitles-hear-one-app-through-a-core-audio-tap.md) (one app's sound as words),
[ADR 0759](0759-her-local-and-system-voices-play-through-the-desk.md) (her voice), and
[ADR 0078](0078-agents-irreversible-actions-wait-for-approval.md) (acting on the computer).

## Context and Problem Statement

"Book Sodam for four tonight, any time around seven." The restaurant has a telephone and nothing else. The call has
to come from the person's own number, so that the place can call back. macOS lets an app open a `tel:` link and no
more: there is no public way to place or end such a call, to hear how it stands or to speak in it. And at the other
end is somebody who did not choose to talk with a machine.

## Decision Drivers

* The other side knows from the first sentence that an AI is calling for somebody
* Nothing is agreed that the person did not ask for or decide
* A number that must not be called is never dialled, whoever asks
* The room of the person is never heard in the call by accident, and nothing of a call is kept
* No private API, and nothing to install where that can be avoided

## Considered Options

* The person's iPhone through the Mac's own call app
* A number of a telephone service, rented by endue AI
* Private frameworks (CallKit and CallServices on macOS)

## Decision Outcome

Chosen option: "the person's iPhone through the Mac's own call app". A rented number is not theirs, and nobody
answers when the place calls it back; private frameworks need protections turned off.

* **Asked each time.** The island asks before each call with the number and where it was found. A yes is for that call.
* **Never dialled.** `desk-call` reads the number and refuses emergency, short and premium numbers and what is no
  number, below everything the brain can reach. Only the runtime may use `call.*`.
* **What she says first** is fixed: she is an AI assistant who calls for somebody. Then a brain writes each sentence
  under rules the code keeps (`calls/rules.ts`): she names no time the person did not name
  or choose, says no long number that is not in the facts, and a booking counts only once day and time were read
  back. What is open is asked on the island with choices while she keeps the line, for a minute at most.
* **Dialling** opens the `tel:` link. The desk presses Call only by the number itself or in the window that opened for
  it, never in a list of earlier calls; where it finds none the person is asked to press it. iPhone Mirroring is asked
  to quit first, since a call made meanwhile ends at once.
* **How it stands** is read from the call's window: by accessibility, else, since many tell it nothing, by the
  system's text recognition of that window's picture, and its round buttons by colour. A call is answered when its
  clock runs, and over when the clock stands still for four seconds.
* **Her voice** is a microphone of its own. A second process of the desk plays only her lines, taps itself silently for
  the room, and publishes the tap as a device, which the desk chooses in the call app's menu. A virtual microphone the
  person installed (BlackHole and the like) is used instead where there is one. If the call app does not listen to it
  within four seconds, the call is hung up and the person is told: they are not left in a call that hears their room.
  Afterwards their own microphone is chosen again.
* **The other side** is heard with the tap of ADR 0850, silent in the room, and shown as words. No sound is stored; the
  words are in the task's panel until the desk quits.
* **After it** the booking goes in the calendar with the number in its notes, and one line says what was booked.

### Consequences

* Good, because the place sees the person's number and can call it back.
* Good, because what a call may do is decided in code a brain cannot talk round.
* Bad, because it stands on how Apple's call app looks: when that changes, the desk asks the person to press.
* Bad, because her own microphone may not do. On macOS 26.5 a second process recorded it cleanly and FaceTime listed
  it, but Apple's voice processing refused it as an input (-10851), as it does every aggregate device. Whether the call
  app takes it shows only in a call; if not, a virtual microphone has to be installed once.
* Bad, because it takes an iPhone, macOS 14.2, Accessibility, Screen Recording and System Audio Recording.
* Bad, because the other side is not told that their words show on the person's screen; no sound of them is kept.
* Bad, because she hears the other side as well as speech recognition does on a telephone line.

### Confirmation

`crates/desk-call`: numbers of every kind, a call from dialling to hanging up over a line in memory, and the presses,
the clock and the microphone over a computer in memory. `packages/runtime/src/calls/*.test.ts`: whole talks with a
place that offers another time, is full, goes silent, is a machine or hangs up. `e2e/hud-calls.spec.ts`: the island.
No test calls anybody. By hand on a Mac with an iPhone, to a number whose owner agreed: that the other side hears her
and she hears them, and how long after a sentence she answers.
