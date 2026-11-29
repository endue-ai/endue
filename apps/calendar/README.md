# apps/calendar

`endue.calendar`, iCalendar files (RFC 5545) in month, week, day and agenda views, in the community folder
format and on the public SDK only (ADR 0035). `contributes.files` opens `*.ics`, `*.ical` and `*.ifb`;
`Mod+Shift+C` opens `~/Calendar/calendar.ics`. Beside its events, read-only, are the system calendar's
(`desk.calendar` items) in each one's name and colour; a toggle or `endue.calendar.layer` hides one.

It reads every RRULE (all FREQs, BYxxx expand and limit, BYSETPOS, WKST, COUNT, UNTIL), RDATE, EXDATE and
RECURRENCE-ID overrides; TZIDs that are IANA names, Windows names or the file's VTIMEZONE; DATE, floating
and UTC times; VALARM reminders. A save writes back everything it read: an unchanged file byte for byte,
an edit only the properties it changed (bare LF line ends stay LF), plus a VTIMEZONE for each TZID it
writes. A series asks whether a change or a deletion is for this event, this and following ones, or all.

It answers the desk's file and buffer requests with exact file scopes. `endue.calendar.events` and
`.conflicts` include the visible system calendars. `.show` and `.current` navigate and read the view.
`.new` preloads the editor for review. `.add`, `.update` and `.delete` change an open calendar buffer.
`.save { calendar }` waits for approval and saves the batch under existing write access (ADR 0388).

| Permission | Why |
| --- | --- |
| `fs:read`, `fs:write` (`${home}/Calendar/**`) | Read, watch and save calendars |
| `cmd:invoke` (`desk.files.changed`, `.open`, `desk.buffers.update`, `desk.palette.pick`) | Changes on disk, the unsaved mark, Open my calendar, Go to a date |
| `ui:notify` | Reminders, while the calendar is open |
| `data:read` (`event` items of `desk.calendar`) | The system calendar's layer; Open my calendar shows it while the file is missing, and New event makes the file |

| Folder | Purpose |
| --- | --- |
| `ui/ical/` | RFC 5545: content lines, components, values, RRULE and its expansion, time zones, VTIMEZONE |
| `ui/calendar/` | Events and occurrences, edits by scope, items, conflicts, alarms, view layouts |
| `ui/*.js` | The controller (`calendar.js`), files, editing, agent commands, reminders, layer, DOM |

Keys when no field has the focus: `t` today, `j`/`k` next and previous, `m` `w` `d` `a` views, `c` new
event, `g` go to a date; arrows move between days in the month grid. Settings start with `endue.calendar.`
(file, view, week-start, time-zone, event-minutes, reminder-minutes, day-start, reminders). The page takes
every colour, font, size, radius and duration from the theme (`tests/theme.test.ts`).

```bash
pnpm exec vitest run apps/calendar
cargo run -p desk-cli -- app validate apps/calendar
```
