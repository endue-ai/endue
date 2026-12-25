---
status: accepted
date: 2026-12-12
decision-makers: Team endue
---

# Eris keeps promises by time or event, on this computer

## Context and Problem Statement

"10분 뒤에 알려줘", "5분 타이머", "3시에 전화하라고 해줘", "회의 끝나면 말해줘": the person asks
Eris to say something later, once (#1315, JV-18 of epic #1289). Routines only repeat (ADR 0500,
ADR 0501) and run a turn; the OS Reminders write (ADR 0481) saves a task but she does not speak at
its time. Where are such promises kept, how are their lines read, and how is one said when the
moment may be a meeting, a shared screen or an empty room?

## Decision Drivers

* Data stays on this computer for now; a restart loses nothing.
* The common lines work without the brain, at once, and offline.
* The person asked for it: the feed's manner, daily limit and gap (ADR 0625) do not hold it back,
  but the room does (ADR 0630).
* Approvals stay in words; a promise needs none.

## Considered Options

* One-off routines in the core's book, each run saying its line.
* Promises of the runtime, kept in the shell storage, said through the attention gate.
* The OS Reminders alone, read back by the feed.

## Decision Outcome

Chosen option: promises of the runtime, because a promise only speaks (a routine runs a turn), the
feed and the gate it is said through live in the runtime, and the OS Reminders cannot hold events.

* **The book** (`promise/book.ts`) keeps each promise: a timer (counts down on her HUD) or a
  reminder, what it is about, its line when the brain wrote one, and a time or an event:
  `meeting-end`, `back`, `run-end` (with words a run must hold) or `file` (a folder and words of
  the name). At most 50 wait and 10 timers run. A told one stays ten minutes, so "10분 미뤄" brings
  it back. It is kept in the shell storage `eris-promises`; what came due while the desk was closed
  is said at the first look.
* **Lines read here** (`promise/words.ts`, `promise/when.ts`), in Korean and English: a length from
  now, a clock time (without am or pm, the next one between 07:00 and 22:59), "내일 아침" and
  "this evening" by the briefing's times (ADR 0626), the events, "얼마 남았어?", "취소해" (bare, only
  within two minutes of the last promise), "10분 미뤄", the list and "할 일에도 넣어줘". A line
  whose subject is only "this" goes to the brain, which fills it in. The talk line and her spoken
  turns ask the keeper after her offers (`promise/answer.ts`); hands-free, a bare "취소" stays the
  grammar's cancel.
* **Her tools**: `desk.promise.add`, `list`, `cancel` and `postpone` (`promise/commands.ts`), for
  other languages, "this" and files.
* **Events** (`promise/events.ts`): the attention state's meeting signal going off (where it is
  unknown, the end of the calendar event in progress); idle, away or a locked screen and then its
  end; the runs going on when it was made all ended (the index's run items, every 15 s); a path
  created in the folder (`fs.watch` after the person allows `fs:read` of it).
* **Telling** (`promise/tell.ts`): every promise is urgent for the gate, so while her voice is held
  a chime (earcon `due`) and a card on her HUD tell it, and she says it once her voice is free; a
  locked screen or her own turn holds it; a promise cancelled or put off since is not said. Each is
  put in the feed as told (`feed/inlet.ts`, source `promise`), so "what did I miss" lists it.
* **Seen**: the HUD shows running timers (the page counts down from the end time) and the card even
  with Listening off, unless `desk.eris.hud` is off; Settings › Eris voice lists promises and
  cancels them. "할 일에도 넣어줘" saves with `desk.reminders.save` to the list of the newest open
  reminder.

### Consequences

* Good, because the common lines work offline in a few milliseconds, and the brain keeps the rest.
* Good, because a promise follows the room as her other lines do, and is never lost to a meeting.
* Bad, because the local reader knows only Korean and English; other languages go through the brain.
* Bad, because a meeting's end where the attention state cannot tell one rests on the calendar, and
  a run's end is seen up to 15 s late.
* Bad, because promises live on this computer only until endue AI keeps them too.

## More Information

* ADR 0625 (the feed), ADR 0626 (the briefing's times), ADR 0630 (the gate), ADR 0604 (the HUD),
  ADR 0602 (earcons), ADR 0481 (the OS Reminders write).
* Overturn: another event is another case in `events.ts`; another language is rows in `words.ts`
  and `when.ts`.
