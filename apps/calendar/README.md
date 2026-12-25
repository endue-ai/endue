# apps/calendar

`endue.calendar`, iCalendar files (RFC 5545) in month, week, day and agenda views, in the community folder
format and on the public SDK only (ADR 0035). `contributes.files` opens `*.ics`, `*.ical` and `*.ifb`;
`Mod+Shift+C` opens `~/Calendar/calendar.ics`. Beside its events are the system calendar's
(`desk.calendar` items) in each one's name and colour; a toggle or `endue.calendar.layer` hides one.

It reads every RRULE (all FREQs, BYxxx, BYSETPOS, WKST, COUNT, UNTIL), RDATE, EXDATE, RECURRENCE-ID;
TZIDs by IANA or Windows name or VTIMEZONE; DATE, floating and UTC times; VALARM. A save writes back all
it read: an unchanged file byte for byte, an edit only the properties it changed (LF ends stay LF), and a
VTIMEZONE per TZID. A series asks if a change is for this event, this and following ones, or all.

It answers file and buffer requests with exact file scopes. `endue.calendar.events` and `.conflicts`
include the visible system calendars; `.show` and `.current` navigate and read the view, `.free` marks
free hours for the desk (ADR 0963); `.new` preloads the editor. `.add`, `.update` and `.delete` change an open calendar buffer, and `.save
{ calendar }` saves the batch after approval (ADR 0388); on a system calendar (its title or
`desk.calendar:<id>`) they queue and `.save` sends them to `desk.calendar.save` (ADR 0481).

| Permission | Why |
| --- | --- |
| `fs:read`, `fs:write` (`${home}/Calendar/**`) | Read, watch and save calendars |
| `cmd:invoke` (`desk.files.changed`, `.open`, `.save`, `desk.buffers.update`, `desk.palette.pick`, `desk.calendar.save`) | Changes on disk, the unsaved mark, Open my calendar, Go to a date, a system calendar's batch |
| `ui:notify` | Reminders, while the calendar is open |
| `data:read` (`event` items of `desk.calendar`); `connector:manage` | The system calendar's layer; Open my calendar shows it while the file is missing, and New event makes the file. With nothing open the page shows the ways in (`ui/connect.js`, ADR 1009): the Mac's Calendar connected in one press, a file to pick, a new calendar |

| Folder | Purpose |
| --- | --- |
| `ui/ical/` | RFC 5545: content lines, components, values, RRULE and its expansion, time zones, VTIMEZONE |
| `ui/calendar/` | Events and occurrences, edits by scope, items, conflicts, alarms, view layouts |
| `ui/*.js` | The controller (`calendar.js`), files, editing, agent commands, reminders, layer, DOM |

Keys with no field focused: `t` today, `j`/`k` next and previous, `m` `w` `d` `a` views, `c` new event,
`g` go to a date; arrows move between days in the month. Settings start with `endue.calendar.` (file, view,
week-start, time-zone, event-minutes, reminder-minutes, day-start, reminders); the page takes its look
from the theme (`tests/theme.test.ts`).

```bash
pnpm exec vitest run apps/calendar
cargo run -p desk-cli -- app validate apps/calendar
```
